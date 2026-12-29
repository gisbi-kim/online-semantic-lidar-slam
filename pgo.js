// Run the live viewer's position/normal shader once as each static LOD arrives.
// Transform feedback keeps bounds, picking and the displayed surface identical.
const vertex = `#version 300 es
precision highp float;
precision highp sampler2D;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in float aKfId;
uniform sampler2D uKfTex;
uniform int uNumKfs;
uniform float uKfTexH;
out vec3 corrected;
out vec3 rotated;
void main() {
      vec3 wp = position;
      vec3 wn = normal;

      // Limit blending to nearby keyframes in time.
      if (uNumKfs > 0) {
        int k0 = clamp(int(aKfId + 0.5), 0, uNumKfs - 1);
        vec3 accP = vec3(0.0);
        vec3 accN = vec3(0.0);
        float wSum = 0.0;
        for (int dk = -6; dk <= 6; dk++) {
          int k = k0 + dk;
          if (k < 0 || k >= uNumKfs) continue;
          float v = (float(k) + 0.5) / uKfTexH;
          vec4 od = texture(uKfTex, vec2(0.875, v));
          vec3 d = position - od.xyz;
          float w = exp(-dot(d, d) * 0.005); // sigma = 10.0 m
          if (w < 1e-4) continue;
          vec4 r0 = texture(uKfTex, vec2(0.125, v));
          vec4 r1 = texture(uKfTex, vec2(0.375, v));
          vec4 r2 = texture(uKfTex, vec2(0.625, v));
          vec3 tp = vec3(
            dot(r0.xyz, position) + r0.w,
            dot(r1.xyz, position) + r1.w,
            dot(r2.xyz, position) + r2.w
          );
          vec3 tn = vec3(
            dot(r0.xyz, normal),
            dot(r1.xyz, normal),
            dot(r2.xyz, normal)
          );
          accP += w * tp;
          accN += w * tn;
          wSum += w;
        }
        if (wSum > 1e-5) {
          wp = accP / wSum;
          float nl = length(accN);
          if (nl > 1e-4) wn = accN / nl;
        } else {
          float v0 = (float(k0) + 0.5) / uKfTexH;
          vec4 r0 = texture(uKfTex, vec2(0.125, v0));
          vec4 r1 = texture(uKfTex, vec2(0.375, v0));
          vec4 r2 = texture(uKfTex, vec2(0.625, v0));
          wp = vec3(dot(r0.xyz, position) + r0.w, dot(r1.xyz, position) + r1.w, dot(r2.xyz, position) + r2.w);
          wn = vec3(dot(r0.xyz, normal), dot(r1.xyz, normal), dot(r2.xyz, normal));
        }
      }

  corrected = wp;
  rotated = normalize(wn);
  gl_Position = vec4(wp, 1.0);
}`;

let gpu;
function createPass() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const gl = canvas.getContext("webgl2", { antialias: false, depth: false });
  if (!gl) throw new Error("WebGL2 unavailable for pose correction");
  const program = gl.createProgram();
  function attach(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  attach(gl.VERTEX_SHADER, vertex);
  attach(gl.FRAGMENT_SHADER, "#version 300 es\nprecision highp float; out vec4 color; void main(){color=vec4(0.0);}");
  gl.transformFeedbackVaryings(program, ["corrected", "rotated"], gl.SEPARATE_ATTRIBS);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.enable(gl.RASTERIZER_DISCARD);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
    gl.texParameteri(gl.TEXTURE_2D, key, gl.NEAREST);
  }
  const inputs = [0,1,2].map(() => gl.createBuffer());
  const outputs = [0,1].map(() => gl.createBuffer());
  return { gl, program, inputs, outputs };
}

let frameCount = 0;
export function setPoseGraph(encoded) {
  frameCount = 0;
  if (!encoded) return;
  const table = new Float32Array(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)).buffer);
  frameCount = table.length / 16;
  if (!Number.isInteger(frameCount) || !frameCount) throw new Error("Invalid PGO table");
  if (!gpu || gpu.gl.isContextLost()) gpu = createPass();
  const { gl, program } = gpu;
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 4, frameCount, 0, gl.RGBA, gl.FLOAT, table);
  gl.uniform1i(gl.getUniformLocation(program, "uNumKfs"), frameCount);
  gl.uniform1f(gl.getUniformLocation(program, "uKfTexH"), frameCount);
}

// Batch the small overview tiles to avoid hundreds of synchronous GPU reads.
export function correctMeshes(geometries) {
  if (!geometries.length) return;
  if (!frameCount || gpu.gl.isContextLost()) throw new Error("Missing PGO graph");
  const { gl, inputs, outputs } = gpu;
  const count = geometries.reduce((sum,g) => sum + g.attributes.position.count, 0);
  const xyz = new Float32Array(3*count);
  const normals = new Int8Array(3*count);
  const keys = new Uint16Array(count);
  let start = 0;
  for (const g of geometries) {
    xyz.set(g.attributes.position.array, start*3);
    normals.set(g.attributes.normal.array, start*3);
    keys.set(g.userData.kf, start);
    start += g.attributes.position.count;
  }
  for (const [i, data, width, type] of [[0,xyz,3,gl.FLOAT],[1,normals,3,gl.BYTE],[2,keys,1,gl.UNSIGNED_SHORT]]) {
    gl.bindBuffer(gl.ARRAY_BUFFER, inputs[i]);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, width, type, i===1, 0, 0);
  }
  for (let i=0; i<2; i++) {
    gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, outputs[i]);
    gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, xyz.byteLength, gl.STREAM_READ);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, i, outputs[i]);
  }
  gl.beginTransformFeedback(gl.POINTS);
  gl.drawArrays(gl.POINTS, 0, count);
  gl.endTransformFeedback();
  const rotated = new Float32Array(xyz.length);
  for (const [i, target] of [[0,xyz],[1,rotated]]) {
    gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, outputs[i]);
    gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, target);
  }
  if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) throw new Error("GPU pose correction failed");
  start = 0;
  for (const g of geometries) {
    const end = start + g.attributes.position.array.length;
    g.attributes.position.array.set(xyz.subarray(start,end));
    const n = g.attributes.normal.array;
    for (let i=0; i<n.length; i++) n[i] = Math.round(127 * rotated[start+i]);
    delete g.userData.kf;
    g.computeBoundingSphere();
    start = end;
  }
}
