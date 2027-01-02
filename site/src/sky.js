// The sky: the logo's spiral as light, with grain. One small shader, drawn at half size and only while it is seen.
const SHADER = `precision highp float;
uniform vec2 size; uniform float turn; uniform vec2 heart; uniform vec2 calm; uniform float reach; uniform float melt; uniform vec3 tint[6];
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
void main(){
  vec2 uv = gl_FragCoord.xy / size;
  vec2 p = (uv - heart) * vec2(size.x / size.y, 1.) * .6;
  p += (noise(p * 1.7 + turn * .15) - .5) * .16;
  float r = length(p) + .02;
  float arm = atan(p.y, p.x) + log(r) * 2.6 - turn;
  float wave = .5 + .5 * cos(arm);
  float near = smoothstep(reach, .03, r) * smoothstep(calm.x, calm.y, uv.y);
  float light = pow(wave, 1.6) * near + smoothstep(.34, .0, r) * .55 * smoothstep(calm.x, calm.y, uv.y);
  vec3 c = mix(tint[0], tint[1], smoothstep(.2, 1.3, r) * (.4 + .6 * (1. - wave)));
  c = mix(c, tint[2], smoothstep(.08, .42, light));
  c = mix(c, tint[3], smoothstep(.36, .72, light));
  c = mix(c, tint[4], smoothstep(.66, .92, light));
  c = mix(c, tint[5], smoothstep(.86, 1.25, light));
  c += (hash(gl_FragCoord.xy + fract(turn) * 91.) - .5) * .1;
  // The lower edge is the plain blue of the page below it, so there is no seam.
  c = mix(tint[0], c, smoothstep(.0, melt, uv.y));
  gl_FragColor = vec4(c, 1.);
}`;
// From the ground to the brightest light.
const TINT = [0.07, 0.18, 0.98, 0.05, 0.1, 0.66, 0.38, 0.52, 1, 1, 0.56, 0.72, 1, 0.45, 0.22, 1, 0.78, 0.25];
export function sky(canvas, place) {
  const gl = canvas.getContext("webgl", { antialias: false, powerPreference: "low-power" });
  // Without WebGL the plain gradient behind it shows.
  if (!gl) return () => {};
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, "attribute vec2 at; void main(){ gl_Position = vec4(at, 0., 1.); }"],
    [gl.FRAGMENT_SHADER, SHADER],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    canvas.remove();
    return () => {};
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, "at");
  gl.vertexAttribPointer(gl.getAttribLocation(program, "at"), 2, gl.FLOAT, false, 0, 0);
  const at = (name) => gl.getUniformLocation(program, name);
  const [size, turn, middle, quiet, far, edge] = ["size", "turn", "heart", "calm", "reach", "melt"].map(at);
  const colors = at("tint");
  let where = place(canvas);
  let shown = true;
  const watcher = new IntersectionObserver(([entry]) => {
    shown = entry.isIntersecting;
  });
  watcher.observe(canvas);
  const fit = new ResizeObserver(() => {
    canvas.width = Math.round(canvas.clientWidth * 0.6);
    canvas.height = Math.round(canvas.clientHeight * 0.6);
    where = place(canvas);
    gl.viewport(0, 0, canvas.width, canvas.height);
    draw(last, true);
  });
  let last = 0;
  const draw = (angle, force) => {
    last = angle;
    if (!shown && !force) return;
    gl.uniform2f(size, canvas.width, canvas.height);
    gl.uniform1f(turn, angle);
    const { heart, calm, reach: wide, melt = 0.0001 } = where;
    gl.uniform2f(middle, ...heart);
    gl.uniform2f(quiet, ...calm);
    gl.uniform1f(far, wide);
    gl.uniform1f(edge, melt);
    gl.uniform3fv(colors, TINT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  fit.observe(canvas);
  return draw;
}
