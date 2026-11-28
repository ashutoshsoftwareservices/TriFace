(() => {
  const container = document.getElementById("jaw-animation-box");
  if (!container) return;

  const canvas = document.getElementById("jaw-canvas");
  const gl = canvas
    ? canvas.getContext("webgl", { antialias: true, alpha: false }) ||
      canvas.getContext("experimental-webgl", { antialias: true, alpha: false })
    : null;

  const tabButtons = container.querySelectorAll("[data-deformity]");
  const motionToggle = document.getElementById("jaw-motion-toggle");
  const resetViewBtn = document.getElementById("jaw-reset-view");
  const titleEl = document.getElementById("jaw-anim-title");
  const descEl = document.getElementById("jaw-anim-desc");
  const stateLabelEl = document.getElementById("jaw-stage-label");

  if (!canvas || !gl) return;

  const modes = {
    class2: {
      title: "3D Class II Mandibular Advancement",
      desc: "Curved 3D maxillofacial model illustrating a recessed lower jaw (Class II) transitioning along a 3D surgical path into balanced Class I alignment.",
      states: [
        "3D Baseline · Class II (Recessed Lower Jaw)",
        "3D Mid-Transition · Advancing Along VSP Path",
        "3D Target · Balanced Class I Alignment"
      ],
      startX: -0.26,
      endX: 0.0
    },
    class3: {
      title: "3D Class III Mandibular Setback",
      desc: "Curved 3D maxillofacial model illustrating a prominent lower jaw (Class III) transitioning along a 3D surgical path into balanced Class I alignment.",
      states: [
        "3D Baseline · Class III (Prominent Lower Jaw)",
        "3D Mid-Transition · Setback Along VSP Path",
        "3D Target · Balanced Class I Alignment"
      ],
      startX: 0.26,
      endX: 0.0
    }
  };

  let currentMode = "class2";
  let autoMotion = true;
  let animBlend = 0.0;
  let animDir = 1;
  let lastTimestamp = null;

  // Centered default 3D camera angles & distance
  const DEFAULT_YAW = 0.35;
  const DEFAULT_PITCH = 0.26;
  const DEFAULT_DISTANCE = 4.2;

  let yaw = DEFAULT_YAW;
  let pitch = DEFAULT_PITCH;
  let distance = DEFAULT_DISTANCE;
  let isDragging = false;
  let lastPointerX = 0;
  let lastPointerY = 0;

  // ---------- 3D Matrix Helpers ----------
  const mat4Identity = () => [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
  ];

  const mat4Multiply = (a, b) => {
    const out = new Array(16);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        out[i * 4 + j] =
          a[i * 4 + 0] * b[0 * 4 + j] +
          a[i * 4 + 1] * b[1 * 4 + j] +
          a[i * 4 + 2] * b[2 * 4 + j] +
          a[i * 4 + 3] * b[3 * 4 + j];
      }
    }
    return out;
  };

  const mat4Perspective = (fovRad, aspect, near, far) => {
    const f = 1.0 / Math.tan(fovRad / 2);
    const nf = 1 / (near - far);
    return [
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0
    ];
  };

  const mat4Translate = (tx, ty, tz) => [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    tx, ty, tz, 1
  ];

  const mat4RotateY = (rad) => {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [
      c, 0, -s, 0,
      0, 1, 0, 0,
      s, 0, c, 0,
      0, 0, 0, 1
    ];
  };

  const mat4RotateX = (rad) => {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [
      1, 0, 0, 0,
      0, c, s, 0,
      0, -s, c, 0,
      0, 0, 0, 1
    ];
  };

  const mat4Scale = (sx, sy, sz) => [
    sx, 0, 0, 0,
    0, sy, 0, 0,
    0, 0, sz, 0,
    0, 0, 0, 1
  ];

  // ---------- Smooth 3D Sphere Mesh ----------
  const createSphereGeometry = (latBands = 18, lonBands = 22) => {
    const positions = [];
    const normals = [];
    const indices = [];

    for (let lat = 0; lat <= latBands; lat++) {
      const theta = (lat * Math.PI) / latBands;
      const sinTheta = Math.sin(theta);
      const cosTheta = Math.cos(theta);

      for (let lon = 0; lon <= lonBands; lon++) {
        const phi = (lon * 2 * Math.PI) / lonBands;
        const x = Math.cos(phi) * sinTheta * 0.5;
        const y = cosTheta * 0.5;
        const z = Math.sin(phi) * sinTheta * 0.5;

        const len = Math.hypot(x, y, z) || 1;
        positions.push(x, y, z);
        normals.push(x / len, y / len, z / len);
      }
    }

    for (let lat = 0; lat < latBands; lat++) {
      for (let lon = 0; lon < lonBands; lon++) {
        const first = lat * (lonBands + 1) + lon;
        const second = first + lonBands + 1;
        indices.push(first, second, first + 1);
        indices.push(second, second + 1, first + 1);
      }
    }

    const expandedPos = [];
    const expandedNorm = [];
    for (let i = 0; i < indices.length; i++) {
      const vi = indices[i] * 3;
      expandedPos.push(positions[vi], positions[vi + 1], positions[vi + 2]);
      expandedNorm.push(normals[vi], normals[vi + 1], normals[vi + 2]);
    }

    return {
      positions: new Float32Array(expandedPos),
      normals: new Float32Array(expandedNorm),
      vertexCount: indices.length
    };
  };

  // ---------- Curved 3D Arch Mesh (Centered around Z = 0) ----------
  const createCurvedArchGeometry = (segments = 24, thicknessY = 0.22, depthZ = 0.56) => {
    const positions = [];
    const normals = [];

    const curvePt = (u) => {
      const x = u * 0.52;
      const archCurve = 1.0 - u * u;
      // Center depth around 0 so the arch doesn't jut out toward the camera
      const z = (archCurve - 0.5) * depthZ * 0.55;
      const yOffset = (1.0 - archCurve) * 0.03;
      return [x, yOffset, z];
    };

    const pushQuad = (a, b, c, d, nx, ny, nz) => {
      positions.push(
        a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2],
        a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]
      );
      for (let k = 0; k < 6; k++) {
        normals.push(nx, ny, nz);
      }
    };

    const halfH = thicknessY * 0.5;
    const wallT = 0.12;

    for (let i = 0; i < segments; i++) {
      const u0 = -1 + (2 * i) / segments;
      const u1 = -1 + (2 * (i + 1)) / segments;
      const p0 = curvePt(u0);
      const p1 = curvePt(u1);

      pushQuad(
        [p0[0], p0[1] + halfH, p0[2] - wallT],
        [p1[0], p1[1] + halfH, p1[2] - wallT],
        [p1[0], p1[1] + halfH, p1[2] + wallT],
        [p0[0], p0[1] + halfH, p0[2] + wallT],
        0, 1, 0
      );

      pushQuad(
        [p0[0], p0[1] - halfH, p0[2] + wallT],
        [p1[0], p1[1] - halfH, p1[2] + wallT],
        [p1[0], p1[1] - halfH, p1[2] - wallT],
        [p0[0], p0[1] - halfH, p0[2] - wallT],
        0, -1, 0
      );

      pushQuad(
        [p0[0], p0[1] - halfH, p0[2] + wallT],
        [p1[0], p1[1] - halfH, p1[2] + wallT],
        [p1[0], p1[1] + halfH, p1[2] + wallT],
        [p0[0], p0[1] + halfH, p0[2] + wallT],
        0, 0.25, 0.96
      );

      pushQuad(
        [p1[0], p1[1] - halfH, p1[2] - wallT],
        [p0[0], p0[1] - halfH, p0[2] - wallT],
        [p0[0], p0[1] + halfH, p0[2] - wallT],
        [p1[0], p1[1] + halfH, p1[2] - wallT],
        0, 0.25, -0.96
      );
    }

    return {
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      vertexCount: positions.length / 3
    };
  };

  // ---------- Shaders ----------
  const vsSource = `
    attribute vec3 aPosition;
    attribute vec3 aNormal;

    uniform mat4 uModel;
    uniform mat4 uView;
    uniform mat4 uProj;

    varying vec3 vNormal;
    varying vec3 vWorldPos;

    void main() {
      vec4 worldPos = uModel * vec4(aPosition, 1.0);
      vWorldPos = worldPos.xyz;
      vNormal = normalize(mat3(uModel) * aNormal);
      gl_Position = uProj * uView * worldPos;
    }
  `;

  const fsSource = `
    precision mediump float;

    uniform vec3 uColor;
    uniform float uAlpha;

    varying vec3 vNormal;
    varying vec3 vWorldPos;

    void main() {
      vec3 N = normalize(vNormal);
      vec3 keyLight = normalize(vec3(0.7, 0.9, 0.8));
      vec3 fillLight = normalize(vec3(-0.75, 0.3, -0.5));
      vec3 viewDir = normalize(vec3(0.0, 0.4, 4.2) - vWorldPos);

      float diffKey = max(dot(N, keyLight), 0.0);
      float diffFill = max(dot(N, fillLight), 0.0) * 0.35;

      vec3 halfKey = normalize(keyLight + viewDir);
      float spec = pow(max(dot(N, halfKey), 0.0), 36.0) * 0.32;

      float rim = pow(1.0 - max(dot(N, viewDir), 0.0), 3.0) * 0.22;

      vec3 base = uColor * (0.34 + diffKey + diffFill);
      vec3 highlight = vec3(1.0, 0.97, 0.88) * spec + vec3(0.43, 0.91, 0.87) * rim;

      gl_FragColor = vec4(base + highlight, uAlpha);
    }
  `;

  const compileShader = (type, src) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  };

  const vs = compileShader(gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl.FRAGMENT_SHADER, fsSource);
  const program = gl.createProgram();
  if (!vs || !fs || !program) return;

  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);

  const aPosition = gl.getAttribLocation(program, "aPosition");
  const aNormal = gl.getAttribLocation(program, "aNormal");
  gl.enableVertexAttribArray(aPosition);
  gl.enableVertexAttribArray(aNormal);

  const uModelLoc = gl.getUniformLocation(program, "uModel");
  const uViewLoc = gl.getUniformLocation(program, "uView");
  const uProjLoc = gl.getUniformLocation(program, "uProj");
  const uColorLoc = gl.getUniformLocation(program, "uColor");
  const uAlphaLoc = gl.getUniformLocation(program, "uAlpha");

  const uploadMesh = (mesh) => {
    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.STATIC_DRAW);

    const normBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.normals, gl.STATIC_DRAW);

    return { posBuf, normBuf, vertexCount: mesh.vertexCount };
  };

  const archMesh = uploadMesh(createCurvedArchGeometry(24, 0.2, 0.56));
  const sphereMesh = uploadMesh(createSphereGeometry(18, 22));

  const bindMesh = (m) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, m.posBuf);
    gl.vertexAttribPointer(aPosition, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, m.normBuf);
    gl.vertexAttribPointer(aNormal, 3, gl.FLOAT, false, 0, 0);
  };

  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  const resizeCanvas = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(300, Math.floor(rect.width * dpr));
    const height = Math.max(220, Math.floor(rect.height * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  };

  const easeInOutCubic = (t) =>
    t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

  const updateStateLabel = (t) => {
    if (!stateLabelEl) return;
    const s = modes[currentMode].states;
    if (t < 0.25) stateLabelEl.textContent = s[0];
    else if (t < 0.78) stateLabelEl.textContent = s[1];
    else stateLabelEl.textContent = s[2];
  };

  const setMode = (modeKey) => {
    if (!modes[modeKey]) return;
    currentMode = modeKey;
    animBlend = 0.0;
    animDir = 1;
    lastTimestamp = null;

    if (titleEl) titleEl.textContent = modes[modeKey].title;
    if (descEl) descEl.textContent = modes[modeKey].desc;

    tabButtons.forEach((btn) => {
      const active = btn.dataset.deformity === modeKey;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    updateStateLabel(0);
  };

  const drawMeshPart = (mesh, modelMat, color, alpha = 1.0) => {
    bindMesh(mesh);
    gl.uniformMatrix4fv(uModelLoc, false, new Float32Array(modelMat));
    gl.uniform3fv(uColorLoc, new Float32Array(color));
    gl.uniform1f(uAlphaLoc, alpha);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.vertexCount);
  };

  const render3D = () => {
    resizeCanvas();

    gl.clearColor(0.047, 0.102, 0.122, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const aspect = canvas.width / Math.max(1, canvas.height);
    const proj = mat4Perspective(0.62, aspect, 0.1, 25.0);

    // Keep camera centered cleanly on the jaw assembly
    const view = mat4Multiply(
      mat4Translate(0, 0.0, -distance),
      mat4Multiply(mat4RotateX(pitch), mat4RotateY(yaw))
    );

    gl.uniformMatrix4fv(uViewLoc, false, new Float32Array(view));
    gl.uniformMatrix4fv(uProjLoc, false, new Float32Array(proj));

    const eased = easeInOutCubic(animBlend);
    const cfg = modes[currentMode];
    const jawShiftX = cfg.startX + (cfg.endX - cfg.startX) * eased;

    // 1. Upper Jaw / Maxillary 3D Arch (Sand-Gold)
    const maxillaMat = mat4Multiply(
      mat4Translate(0.0, 0.18, 0),
      mat4Scale(0.95, 0.95, 0.95)
    );
    drawMeshPart(archMesh, maxillaMat, [0.79, 0.65, 0.42], 0.94);

    // Upper 3D teeth crowns
    for (let i = 0; i < 6; i++) {
      const u = -0.55 + (i / 5) * 1.1;
      const tx = u * 0.49;
      const tz = ((1 - u * u) - 0.5) * 0.15 + 0.08;
      const toothMat = mat4Multiply(
        mat4Translate(tx, 0.02, tz),
        mat4Scale(0.075, 0.095, 0.08)
      );
      drawMeshPart(sphereMesh, toothMat, [0.96, 0.95, 0.92], 1.0);
    }

    // 2. Left & Right 3D Condyles + Rami
    for (const side of [-1, 1]) {
      const zPos = side * 0.24;

      const condyleMat = mat4Multiply(
        mat4Translate(-0.46, 0.5, zPos),
        mat4Scale(0.14, 0.12, 0.14)
      );
      drawMeshPart(sphereMesh, condyleMat, [0.79, 0.65, 0.42], 0.95);

      const ramusMat = mat4Multiply(
        mat4Translate(-0.46, 0.14, zPos),
        mat4Multiply(mat4RotateY(side * 0.12), mat4Scale(0.16, 0.62, 0.12))
      );
      drawMeshPart(sphereMesh, ramusMat, [0.18, 0.49, 0.47], 0.94);
    }

    // 3. Lower Jaw / Mandibular 3D Arch (Teal-Cyan)
    const mandibleMat = mat4Multiply(
      mat4Translate(jawShiftX, -0.2, 0),
      mat4Scale(0.98, 1.0, 0.98)
    );
    drawMeshPart(archMesh, mandibleMat, [0.36, 0.74, 0.70], 0.98);

    // Chin contour (mentum)
    const chinMat = mat4Multiply(
      mat4Translate(jawShiftX, -0.21, 0.15),
      mat4Scale(0.22, 0.18, 0.15)
    );
    drawMeshPart(sphereMesh, chinMat, [0.46, 0.82, 0.78], 0.98);

    // Lower 3D teeth crowns
    for (let i = 0; i < 6; i++) {
      const u = -0.55 + (i / 5) * 1.1;
      const tx = u * 0.51 + jawShiftX;
      const tz = ((1 - u * u) - 0.5) * 0.16 + 0.08;
      const toothMat = mat4Multiply(
        mat4Translate(tx, -0.06, tz),
        mat4Scale(0.072, 0.09, 0.078)
      );
      drawMeshPart(sphereMesh, toothMat, [0.95, 0.91, 0.82], 1.0);
    }
  };

  const animate = (timestamp) => {
    if (lastTimestamp === null) lastTimestamp = timestamp;
    const dt = Math.min((timestamp - lastTimestamp) / 1000, 0.08);
    lastTimestamp = timestamp;

    if (autoMotion) {
      animBlend += dt * 0.34 * animDir;
      if (animBlend >= 1.0) {
        animBlend = 1.0;
        animDir = -1;
      } else if (animBlend <= 0.0) {
        animBlend = 0.0;
        animDir = 1;
      }
      updateStateLabel(animBlend);
    }

    render3D();
    window.requestAnimationFrame(animate);
  };

  // Drag-to-orbit 3D camera
  canvas.addEventListener("pointerdown", (e) => {
    isDragging = true;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!isDragging) return;
    const dx = e.clientX - lastPointerX;
    const dy = e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;

    yaw += dx * 0.01;
    pitch = Math.max(-0.9, Math.min(0.9, pitch + dy * 0.008));
  });

  const stopDrag = () => {
    isDragging = false;
  };
  canvas.addEventListener("pointerup", stopDrag);
  canvas.addEventListener("pointercancel", stopDrag);

  // Scroll wheel 3D zoom
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      distance = Math.max(2.6, Math.min(6.0, distance + e.deltaY * 0.002));
    },
    { passive: false }
  );

  if (resetViewBtn) {
    resetViewBtn.addEventListener("click", () => {
      yaw = DEFAULT_YAW;
      pitch = DEFAULT_PITCH;
      distance = DEFAULT_DISTANCE;
    });
  }

  tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      setMode(btn.dataset.deformity);
    });
  });

  if (motionToggle) {
    motionToggle.addEventListener("click", () => {
      autoMotion = !autoMotion;
      motionToggle.setAttribute("aria-pressed", String(!autoMotion));
      motionToggle.innerHTML = autoMotion
        ? '<i class="bi bi-pause-fill"></i> <span>Pause</span>'
        : '<i class="bi bi-play-fill"></i> <span>Play</span>';
    });
  }

  setMode("class2");
  window.requestAnimationFrame(animate);
})();