/**
 * G7x2 WebGL 即時濾鏡引擎（v6 林襄閃光 G7x2 / G12 升級版）
 * 支援：
 * - 林襄閃光 G7x2（去黃、壓油光、救背光暗臉、五官立體微對比）
 * - 閃光 G12（清冷通透、強效陰影提亮、數位卡片機閃光直打感）
 * - Canon 經典冷白 / 粉嫩 / 奶油風格與原圖對比
 */

const G7X2_PRESETS = {
  linxiang_full: {
    name: '林襄完整版',
    intensity: 0.30, // 對應第 1 層閃光 G7x2 30%（同時內建第 2 層透亮肌 12% + 第 3 層質感 10%）
    pink: 0.62,
    glow: 0.30,
    exposure: 0.18,
    contrast: 0.10,
    coolness: 0.45,
    shadowLift: 0.58,
    shadowBlue: 0.13,
    oilControl: 0.68,
    clarity: 0.44,
    sharpen: 0.30, // 對應第 4 步：調色 → 細節 → 銳化 +30
    flashScale: 1.95,
  },
  linxiang: {
    name: '林襄 20%',
    intensity: 0.20,
    pink: 0.58,
    glow: 0.32,
    exposure: 0.16,
    contrast: 0.06,
    coolness: 0.42,
    shadowLift: 0.52,
    shadowBlue: 0.12,
    oilControl: 0.65,
    clarity: 0.36,
    sharpen: 0.15,
    flashScale: 2.2,
  },
  g12: {
    name: '閃光 G12',
    intensity: 0.50,
    pink: 0.46,
    glow: 0.42,
    exposure: 0.22,
    contrast: 0.05,
    coolness: 0.50,
    shadowLift: 0.62,
    shadowBlue: 0.18,
    oilControl: 0.55,
    clarity: 0.30,
    sharpen: 0.20,
    flashScale: 1.55,
  },
  classic: {
    name: 'G7x2 冷白',
    intensity: 0.85,
    pink: 0.60,
    glow: 0.38,
    exposure: 0.12,
    contrast: -0.08,
    coolness: 0.24,
    shadowLift: 0.16,
    shadowBlue: 0.08,
    oilControl: 0.25,
    clarity: 0.10,
    sharpen: 0.12,
    flashScale: 1.0,
  },
  pink: {
    name: 'G7x2 粉嫩',
    intensity: 0.90,
    pink: 0.85,
    glow: 0.44,
    exposure: 0.16,
    contrast: -0.10,
    coolness: 0.15,
    shadowLift: 0.20,
    shadowBlue: 0.05,
    oilControl: 0.28,
    clarity: 0.08,
    sharpen: 0.10,
    flashScale: 1.0,
  },
  creamy: {
    name: 'G7x2 奶油',
    intensity: 0.82,
    pink: 0.50,
    glow: 0.65,
    exposure: 0.18,
    contrast: -0.16,
    coolness: 0.10,
    shadowLift: 0.24,
    shadowBlue: 0.06,
    oilControl: 0.20,
    clarity: 0.0,
    sharpen: 0.05,
    flashScale: 1.0,
  },
  original: {
    name: '原圖',
    intensity: 0.0,
    pink: 0.0,
    glow: 0.0,
    exposure: 0.0,
    contrast: 0.0,
    coolness: 0.0,
    shadowLift: 0.0,
    shadowBlue: 0.0,
    oilControl: 0.0,
    clarity: 0.0,
    sharpen: 0.0,
    flashScale: 1.0,
  },
};

const VERTEX_SHADER_SRC = `
  attribute vec2 a_position;
  attribute vec2 a_texCoord;
  varying vec2 v_texCoord;

  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
    v_texCoord = a_texCoord;
  }
`;

const FRAGMENT_SHADER_SRC = `
  precision mediump float;

  uniform sampler2D u_image;
  uniform vec2 u_texelSize;
  uniform vec2 u_cropScale;
  uniform vec2 u_cropOffset;
  uniform float u_mirror;

  // 濾鏡參數
  uniform float u_intensity;
  uniform float u_pink;
  uniform float u_glow;
  uniform float u_exposure;
  uniform float u_contrast;
  uniform float u_coolness;
  uniform float u_shadowLift;
  uniform float u_shadowBlue;
  uniform float u_oilControl;
  uniform float u_clarity;
  uniform float u_sharpen;

  varying vec2 v_texCoord;

  vec3 rgb2hsv(vec3 c) {
    vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
    vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
    vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
    float d = q.x - min(q.w, q.y);
    float e = 1.0e-10;
    return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
  }

  vec3 hsv2rgb(vec3 c) {
    vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
    vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
    return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
  }

  vec2 mapUV(vec2 uv) {
    vec2 mapped = uv;
    if (u_mirror > 0.5) {
      mapped.x = 1.0 - mapped.x;
    }
    return mapped * u_cropScale + u_cropOffset;
  }

  vec3 sampleSoftBlur(vec2 uv, float radius) {
    vec2 stepSize = u_texelSize * radius;
    vec3 sum = texture2D(u_image, uv).rgb * 0.24;
    sum += texture2D(u_image, uv + vec2(stepSize.x, 0.0)).rgb * 0.11;
    sum += texture2D(u_image, uv - vec2(stepSize.x, 0.0)).rgb * 0.11;
    sum += texture2D(u_image, uv + vec2(0.0, stepSize.y)).rgb * 0.11;
    sum += texture2D(u_image, uv - vec2(0.0, stepSize.y)).rgb * 0.11;
    sum += texture2D(u_image, uv + vec2(stepSize.x, stepSize.y) * 0.72).rgb * 0.08;
    sum += texture2D(u_image, uv + vec2(-stepSize.x, stepSize.y) * 0.72).rgb * 0.08;
    sum += texture2D(u_image, uv + vec2(stepSize.x, -stepSize.y) * 0.72).rgb * 0.08;
    sum += texture2D(u_image, uv + vec2(-stepSize.x, -stepSize.y) * 0.72).rgb * 0.08;
    return sum;
  }

  void main() {
    vec2 uv = mapUV(v_texCoord);
    vec3 orig = texture2D(u_image, uv).rgb;

    if (u_intensity <= 0.001) {
      gl_FragColor = vec4(orig, 1.0);
      return;
    }

    vec3 col = orig;
    vec3 blurWide = sampleSoftBlur(uv, 3.6);

    // 1. 高光奶油柔光（僅作用於亮部，保持五官細節清晰）
    if (u_glow > 0.01) {
      float blurLuma = dot(blurWide, vec3(0.299, 0.587, 0.114));
      vec3 bloom = blurWide * smoothstep(0.54, 0.98, blurLuma);
      col = 1.0 - (1.0 - col) * (1.0 - bloom * (u_glow * 0.26));
    }

    // 2. 閃光補光與背光黑臉救援（精準提亮暗部，保護窗外/夜景亮部不死白）
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    float shadowMask = pow(1.0 - clamp(luma, 0.0, 1.0), 1.9);
    float highlightProtect = 1.0 - smoothstep(0.68, 0.96, luma);

    // 柔和提亮暗處與中間調（救背光臉、夜景暗臉）
    col *= pow(2.0, u_exposure * 0.85 * (0.45 + 0.55 * highlightProtect));
    col += shadowMask * u_shadowLift * 0.24 * (0.5 + 0.5 * col);

    // 3. 五官與畫面立體感微對比（Clarity）
    if (u_clarity > 0.01) {
      vec3 localDiff = col - blurWide;
      col += localDiff * (u_clarity * 0.42) * (0.4 + 0.6 * highlightProtect);
    }

    // 柔和對比與高光滾降
    col = (col - 0.5) * (1.0 + u_contrast) + 0.5;
    col = col / (1.0 + max(col - 0.86, 0.0) * 0.48);
    col = clamp(col, 0.0, 1.0);

    // 4. Canon G7x2 膚色冷白粉嫩 + 去臉部油光演算法
    vec3 hsv = rgb2hsv(col);

    // 定位膚色區間（紅橘到黃橘）
    float hueDist = min(abs(hsv.x - 0.055), 1.0 - abs(hsv.x - 0.055));
    float skinHueMask = 1.0 - smoothstep(0.04, 0.12, hueDist);
    float skinSatMask = smoothstep(0.07, 0.22, hsv.y) * (1.0 - smoothstep(0.68, 0.90, hsv.y));
    float skinValMask = smoothstep(0.14, 0.42, hsv.z);
    float skinMask = skinHueMask * skinSatMask * skinValMask;

    // 壓制臉部油光反光（膚色高光區域柔化微壓，減少油亮反光）
    if (u_oilControl > 0.01) {
      float oilMask = skinMask * smoothstep(0.62, 0.92, hsv.z);
      hsv.z -= oilMask * (u_oilControl * 0.09);
      hsv.y = mix(hsv.y, hsv.y * 0.88, oilMask * u_oilControl);
    }

    // 去除黃氣、提亮膚色、微偏粉嫩血色
    hsv.y *= 1.0 - skinMask * (0.20 + u_pink * 0.14);
    hsv.z = min(1.0, hsv.z + skinMask * (0.045 + u_pink * 0.045));
    hsv.x = fract(hsv.x - skinMask * (0.012 * u_pink));

    col = hsv2rgb(hsv);

    // 5. 整體去黃冷白平衡 + 粉嫩 Tint + 暗部微冷藍
    col.r += u_pink * 0.028 - u_coolness * 0.018;
    col.g += u_pink * 0.003 - u_coolness * 0.006;
    col.b += u_coolness * 0.048 + u_pink * 0.020;

    col.b += shadowMask * u_shadowBlue * 0.12;
    col.g += shadowMask * u_shadowBlue * 0.03;

    col = clamp(col, 0.0, 1.0);

    vec3 finalColor = mix(orig, col, clamp(u_intensity, 0.0, 1.0));

    // 6. 最後步驟：高清細節銳化（對應林襄「調色 → 細節 → 銳化 +30」，消除霧化感）
    if (u_sharpen > 0.005) {
      vec3 nU = texture2D(u_image, uv + vec2(0.0, u_texelSize.y)).rgb;
      vec3 nD = texture2D(u_image, uv - vec2(0.0, u_texelSize.y)).rgb;
      vec3 nL = texture2D(u_image, uv - vec2(u_texelSize.x, 0.0)).rgb;
      vec3 nR = texture2D(u_image, uv + vec2(u_texelSize.x, 0.0)).rgb;
      vec3 avgN = (nU + nD + nL + nR) * 0.25;
      vec3 detail = orig - avgN;
      // 柔和限制極端邊緣，避免產生刺眼白邊或放大暗部噪點
      vec3 clampedDetail = clamp(detail, vec3(-0.18), vec3(0.18));
      finalColor = clamp(finalColor + clampedDetail * (u_sharpen * 1.45), 0.0, 1.0);
    }

    gl_FragColor = vec4(finalColor, 1.0);
  }
`;

class G7x2Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl', {
      preserveDrawingBuffer: true,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });

    if (!this.gl) {
      throw new Error('此瀏覽器不支援 WebGL，無法執行即時濾鏡。');
    }

    this._initProgram();
    this._initBuffers();
    this._initTexture();
  }

  _compileShader(type, source) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const err = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error('Shader 編譯失敗: ' + err);
    }
    return shader;
  }

  _initProgram() {
    const gl = this.gl;
    const vs = this._compileShader(gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = this._compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error('WebGL Program 連結失敗: ' + gl.getProgramInfoLog(program));
    }

    gl.useProgram(program);
    this.program = program;

    this.locations = {
      a_position: gl.getAttribLocation(program, 'a_position'),
      a_texCoord: gl.getAttribLocation(program, 'a_texCoord'),
      u_image: gl.getUniformLocation(program, 'u_image'),
      u_texelSize: gl.getUniformLocation(program, 'u_texelSize'),
      u_cropScale: gl.getUniformLocation(program, 'u_cropScale'),
      u_cropOffset: gl.getUniformLocation(program, 'u_cropOffset'),
      u_mirror: gl.getUniformLocation(program, 'u_mirror'),
      u_intensity: gl.getUniformLocation(program, 'u_intensity'),
      u_pink: gl.getUniformLocation(program, 'u_pink'),
      u_glow: gl.getUniformLocation(program, 'u_glow'),
      u_exposure: gl.getUniformLocation(program, 'u_exposure'),
      u_contrast: gl.getUniformLocation(program, 'u_contrast'),
      u_coolness: gl.getUniformLocation(program, 'u_coolness'),
      u_shadowLift: gl.getUniformLocation(program, 'u_shadowLift'),
      u_shadowBlue: gl.getUniformLocation(program, 'u_shadowBlue'),
      u_oilControl: gl.getUniformLocation(program, 'u_oilControl'),
      u_clarity: gl.getUniformLocation(program, 'u_clarity'),
      u_sharpen: gl.getUniformLocation(program, 'u_sharpen'),
    };
  }

  _initBuffers() {
    const gl = this.gl;
    const positions = new Float32Array([
      -1, -1,
       1, -1,
      -1,  1,
      -1,  1,
       1, -1,
       1,  1,
    ]);
    const texCoords = new Float32Array([
      0, 1,
      1, 1,
      0, 0,
      0, 0,
      1, 1,
      1, 0,
    ]);

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(this.locations.a_position);
    gl.vertexAttribPointer(this.locations.a_position, 2, gl.FLOAT, false, 0, 0);

    const texBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texBuf);
    gl.bufferData(gl.ARRAY_BUFFER, texCoords, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(this.locations.a_texCoord);
    gl.vertexAttribPointer(this.locations.a_texCoord, 2, gl.FLOAT, false, 0, 0);
  }

  _initTexture() {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.texture = tex;
  }

  /**
   * 繪製來源畫面（video 或 Image）到 Canvas，並套用 G7x2 濾鏡與平滑變焦
   */
  render(source, srcWidth, srcHeight, outWidth, outHeight, params, mirror = false, zoom = 1.0, bypass = false) {
    if (!srcWidth || !srcHeight || !outWidth || !outHeight) return;

    const gl = this.gl;
    if (this.canvas.width !== outWidth || this.canvas.height !== outHeight) {
      this.canvas.width = outWidth;
      this.canvas.height = outHeight;
    }

    gl.viewport(0, 0, outWidth, outHeight);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

    const srcAspect = srcWidth / srcHeight;
    const outAspect = outWidth / outHeight;
    let cropScaleX = 1.0;
    let cropScaleY = 1.0;

    if (srcAspect > outAspect) {
      cropScaleX = outAspect / srcAspect;
    } else {
      cropScaleY = srcAspect / outAspect;
    }

    const safeZoom = Math.max(1.0, Math.min(4.0, zoom || 1.0));
    cropScaleX /= safeZoom;
    cropScaleY /= safeZoom;

    const cropOffsetX = (1.0 - cropScaleX) * 0.5;
    const cropOffsetY = (1.0 - cropScaleY) * 0.5;

    // 若使用者正按住「對比原圖」，強制輸出 0% 原圖
    const effectiveIntensity = bypass
      ? 0.0
      : Math.min(1.0, (params.intensity || 0) * (params.flashScale || 1.0));

    gl.uniform1i(this.locations.u_image, 0);
    gl.uniform2f(this.locations.u_texelSize, 1.0 / srcWidth, 1.0 / srcHeight);
    gl.uniform2f(this.locations.u_cropScale, cropScaleX, cropScaleY);
    gl.uniform2f(this.locations.u_cropOffset, cropOffsetX, cropOffsetY);
    gl.uniform1f(this.locations.u_mirror, mirror ? 1.0 : 0.0);

    gl.uniform1f(this.locations.u_intensity, effectiveIntensity);
    gl.uniform1f(this.locations.u_pink, params.pink || 0);
    gl.uniform1f(this.locations.u_glow, params.glow || 0);
    gl.uniform1f(this.locations.u_exposure, params.exposure || 0);
    gl.uniform1f(this.locations.u_contrast, params.contrast || 0);
    gl.uniform1f(this.locations.u_coolness, params.coolness || 0);
    gl.uniform1f(this.locations.u_shadowLift, params.shadowLift || 0);
    gl.uniform1f(this.locations.u_shadowBlue, params.shadowBlue || 0);
    gl.uniform1f(this.locations.u_oilControl, params.oilControl || 0);
    gl.uniform1f(this.locations.u_clarity, params.clarity || 0);
    gl.uniform1f(this.locations.u_sharpen, bypass ? 0.0 : (params.sharpen || 0));

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}

window.G7X2_PRESETS = G7X2_PRESETS;
window.G7x2Renderer = G7x2Renderer;
