/* ==========================================================================
   script.js — Merry Christmas
   Visualisasi bola kaca salju (snow globe) 3D interaktif dengan Three.js.
   Seluruh objek utama (bola kaca, alas, tanah bersalju, karakter laki-laki &
   perempuan, pohon cemara, boneka salju mini, hadiah, lentera, ornamen, dan
   partikel salju) dibangun penuh sebagai geometri 3D.

   Ketentuan interaksi:
   - Tidak ada tombol kontrol rotasi maupun aktivasi salju.
   - Rotasi hanya melalui swipe / drag (Pointer Events).
   - Hujan salju hanya aktif setelah deteksi shake (DeviceMotion API).
   - Saat pertama kali dibuka, partikel salju tampak diam di dalam globe.
   ========================================================================== */

(function () {
  'use strict';

  /* ------------------------------------------------------------------------
     Palet Warna & Konfigurasi
     ------------------------------------------------------------------------ */
  var COLORS = {
    christmasRed: 0xB22222,
    forestGreen: 0x145A32,
    pineDark: 0x0E4023,
    pineLight: 0x1E7241,
    gold: 0xD4AF37,
    goldBright: 0xF5DC8E,
    snowWhite: 0xFFFFFF,
    warmCream: 0xFFF1D6,
    deepBrown: 0x5C3A21,
    woodDark: 0x3D2514,
    midnightBlue: 0x101B35,
    skinLight: 0xF5CFB3,
    cheekBlush: 0xE8928C,
    hairDarkBrown: 0x3B2314,
    hairChestnut: 0x5B321C,
    pantsDark: 0x222D3D,
    carrotOrange: 0xE06D1F,
    coalDark: 0x1B1D24
  };

  var GLOBE_CONFIG = {
    sphereRadius: 2.20,
    innerRadius: 2.04,
    sphereCenterY: 0.42,
    snowBaseY: -0.96,
    snowRadius: 1.70,
    snowDomeHeight: 0.28
  };

  var ROTATION_CONFIG = {
    sensitivity: 0.0075,
    smoothing: 9.0,
    minX: -0.36,
    maxX: 0.42,
    initialX: 0.08,
    initialY: 0.0
  };

  var SHAKE_CONFIG = {
    threshold: 12.0,
    cooldown: 900,
    snowDuration: 7.0
  };

  /* ------------------------------------------------------------------------
     State Program
     ------------------------------------------------------------------------ */
  var scene = null;
  var camera = null;
  var renderer = null;
  var envRenderTarget = null;
  var clock = null;

  var snowGlobeRoot = null;
  var globeGroup = null;
  var glassSphere = null;
  var globeBase = null;
  var groundGroup = null;
  var charactersGroup = null;

  var fairyBulbs = [];
  var starToppers = [];
  var interiorLight = null;
  var lanternLight = null;

  // State rotasi swipe / drag
  var isDragging = false;
  var activePointerId = null;
  var previousX = 0;
  var previousY = 0;
  var targetRotationX = ROTATION_CONFIG.initialX;
  var targetRotationY = ROTATION_CONFIG.initialY;
  var currentRotationX = ROTATION_CONFIG.initialX;
  var currentRotationY = ROTATION_CONFIG.initialY;

  // State sensor gerak
  var motionAvailable = false;
  var motionPermission = false;
  var permissionRequested = false;
  var motionListenerAttached = false;
  var previousAccelerationX = null;
  var previousAccelerationY = null;
  var previousAccelerationZ = null;
  var lastShakeTime = 0;

  // State partikel salju
  var snowParticles = null;
  var snowPositions = null;
  var snowRestPositions = null;
  var snowVelocities = null;
  var snowDrifts = null;
  var snowSizes = null;
  var snowCount = 0;
  var isSnowing = false;
  var snowState = 'diam'; // 'diam' | 'turun' | 'mengendap'
  var snowTimer = 0;

  // State animasi & responsivitas
  var isPageActive = true;
  var elapsedTime = 0;
  var baseGlobeOffsetY = 0;
  var globeScale = 1.0;

  // Elemen DOM
  var containerEl = null;
  var canvasEl = null;
  var statusEl = null;
  var fallbackEl = null;

  /* ------------------------------------------------------------------------
     Helper Umum
     ------------------------------------------------------------------------ */
  function setSensorStatus(message, visible) {
    if (!statusEl) return;
    if (visible && message) {
      statusEl.textContent = message;
      statusEl.hidden = false;
    } else {
      statusEl.textContent = '';
      statusEl.hidden = true;
    }
  }

  function showFallback(message) {
    if (!fallbackEl) return;
    if (message) fallbackEl.textContent = message;
    fallbackEl.hidden = false;
    if (canvasEl) canvasEl.style.display = 'none';
  }

  function getGroundHeightAt(x, z) {
    var dist = Math.sqrt(x * x + z * z);
    var rNorm = Math.min(1, dist / GLOBE_CONFIG.snowRadius);
    var domeY = Math.sqrt(Math.max(0, 1 - rNorm * rNorm)) * GLOBE_CONFIG.snowDomeHeight;
    var drift =
      Math.sin(x * 2.2 + 0.5) * Math.cos(z * 2.0 - 0.3) * 0.032 +
      Math.sin(x * 4.1 - z * 3.1) * 0.012;
    var backLift = z < -0.1 ? Math.min(0.09, -z * 0.10) : 0;
    return GLOBE_CONFIG.snowBaseY + domeY + drift * Math.max(0, 1 - rNorm * 0.4) + backLift;
  }

  function getInnerRadiusAtY(y, margin) {
    var r = GLOBE_CONFIG.innerRadius - (margin || 0.08);
    var dy = y - GLOBE_CONFIG.sphereCenterY;
    var rem = r * r - dy * dy;
    return rem > 0 ? Math.sqrt(rem) : 0;
  }

  function initNightSkyElements() {
    var starsLayer = document.getElementById('stars-layer');
    var bokehLayer = document.getElementById('bokeh-layer');
    var i;

    if (starsLayer) {
      var starCount = window.innerWidth <= 768 ? 44 : 80;
      for (i = 0; i < starCount; i++) {
        var star = document.createElement('span');
        star.className = 'sky-star';
        var size = 1 + Math.random() * 2.4;
        star.style.width = size.toFixed(1) + 'px';
        star.style.height = size.toFixed(1) + 'px';
        star.style.left = (Math.random() * 100).toFixed(2) + '%';
        star.style.top = (Math.random() * 78).toFixed(2) + '%';
        star.style.setProperty('--twinkle-duration', (2.6 + Math.random() * 4.2).toFixed(2) + 's');
        star.style.setProperty('--twinkle-delay', (Math.random() * 4).toFixed(2) + 's');
        if (Math.random() > 0.62) {
          star.style.background = '#FFF1D6';
        }
        starsLayer.appendChild(star);
      }
    }

    if (bokehLayer) {
      var palette = [
        'rgba(212, 175, 55, 0.44)',
        'rgba(255, 241, 214, 0.34)',
        'rgba(178, 34, 34, 0.28)',
        'rgba(20, 90, 50, 0.32)'
      ];
      var count = window.innerWidth <= 768 ? 10 : 16;
      for (i = 0; i < count; i++) {
        var dot = document.createElement('span');
        dot.className = 'bokeh-dot';
        var bSize = 36 + Math.random() * 98;
        dot.style.width = bSize.toFixed(0) + 'px';
        dot.style.height = bSize.toFixed(0) + 'px';
        dot.style.left = (Math.random() * 100).toFixed(1) + '%';
        dot.style.top = (Math.random() * 100).toFixed(1) + '%';
        dot.style.background = 'radial-gradient(circle, ' + palette[i % palette.length] + ' 0%, rgba(255,255,255,0) 70%)';
        dot.style.filter = 'blur(' + (6 + Math.random() * 10).toFixed(0) + 'px)';
        dot.style.setProperty('--drift-duration', (8 + Math.random() * 7).toFixed(1) + 's');
        dot.style.setProperty('--drift-delay', (Math.random() * 5).toFixed(1) + 's');
        dot.style.setProperty('--dx', ((Math.random() - 0.5) * 26).toFixed(0) + 'px');
        dot.style.setProperty('--dy', ((Math.random() - 0.5) * 26).toFixed(0) + 'px');
        dot.style.setProperty('--min-opacity', (0.14 + Math.random() * 0.14).toFixed(2));
        dot.style.setProperty('--max-opacity', (0.34 + Math.random() * 0.22).toFixed(2));
        bokehLayer.appendChild(dot);
      }
    }
  }

  function createEnvironmentMap(targetRenderer) {
    var envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x0D162C);

    function addPanel(w, h, color, x, y, z) {
      var mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ color: color, side: THREE.DoubleSide })
      );
      mesh.position.set(x, y, z);
      mesh.lookAt(0, 0, 0);
      envScene.add(mesh);
    }

    addPanel(16, 10, 0xFFF4DC, -3.5, 9.0, 4.5);
    addPanel(4.5, 11, 0xE8F1FF, -9.5, 3.8, 7.0);
    addPanel(3.5, 8.5, 0xFFD47F, 9.5, 2.5, 5.5);
    addPanel(18, 6.0, 0x6B1818, 0, -6.8, 4.5);
    addPanel(16, 9.0, 0x164A32, 0, 2.0, -10.0);

    var pmrem = new THREE.PMREMGenerator(targetRenderer);
    pmrem.compileEquirectangularShader();
    var rt = pmrem.fromScene(envScene, 0.04);
    pmrem.dispose();

    envScene.traverse(function (obj) {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    });

    return rt;
  }

  function createGlowSpriteTexture(innerColor, midColor) {
    var size = 64;
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d');
    var grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, innerColor || 'rgba(255, 241, 214, 0.96)');
    grad.addColorStop(0.38, midColor || 'rgba(212, 175, 55, 0.36)');
    grad.addColorStop(1.0, 'rgba(255, 220, 140, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    return new THREE.CanvasTexture(canvas);
  }

  function createContactShadow(radiusX, radiusZ) {
    var size = 128;
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d');
    var grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(38, 54, 84, 0.35)');
    grad.addColorStop(0.55, 'rgba(38, 54, 84, 0.14)');
    grad.addColorStop(1, 'rgba(38, 54, 84, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    var mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(radiusX * 2, radiusZ * 2),
      new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(canvas),
        transparent: true,
        depthWrite: false
      })
    );
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  }

  /* ------------------------------------------------------------------------
     1. Inisialisasi Scene, Camera, Renderer, dan Pencahayaan
     ------------------------------------------------------------------------ */
  function initScene() {
    var width = Math.max(1, window.innerWidth);
    var height = Math.max(1, window.innerHeight);

    scene = new THREE.Scene();

    camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 60);
    camera.position.set(0, 0.32, 11.8);
    camera.lookAt(0, 0.05, 0);

    renderer = new THREE.WebGLRenderer({
      canvas: canvasEl,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if ('outputEncoding' in renderer && THREE.sRGBEncoding) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.14;

    envRenderTarget = createEnvironmentMap(renderer);
    scene.environment = envRenderTarget.texture;

    var ambientLight = new THREE.AmbientLight(0xFFF1D6, 0.70);
    scene.add(ambientLight);

    var hemiLight = new THREE.HemisphereLight(0xDCE8FF, 0x5C3A21, 0.48);
    scene.add(hemiLight);

    var keyLight = new THREE.DirectionalLight(0xFFF1D6, 1.40);
    keyLight.position.set(4.5, 6.4, 6.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.camera.left = -3.8;
    keyLight.shadow.camera.right = 3.8;
    keyLight.shadow.camera.top = 3.8;
    keyLight.shadow.camera.bottom = -3.8;
    keyLight.shadow.bias = -0.0006;
    scene.add(keyLight);

    var rimLight = new THREE.DirectionalLight(0x9EC2FF, 0.68);
    rimLight.position.set(-5.0, 3.8, -4.2);
    scene.add(rimLight);

    var fillLight = new THREE.PointLight(0xFFD89C, 1.08, 11.5, 1.6);
    fillLight.position.set(0.2, 0.9, 3.5);
    scene.add(fillLight);

    clock = new THREE.Clock();
  }

  /* ------------------------------------------------------------------------
     2. Bola Kaca Transparan
     ------------------------------------------------------------------------ */
  function createGlassSphere() {
    var group = new THREE.Group();
    group.name = 'glassSphereGroup';

    var radius = GLOBE_CONFIG.sphereRadius;
    var centerY = GLOBE_CONFIG.sphereCenterY;

    var glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xF5FAFF,
      transparent: true,
      opacity: 0.11,
      roughness: 0.04,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      reflectivity: 1.0,
      envMapIntensity: 1.88,
      depthWrite: false,
      side: THREE.FrontSide
    });

    var sphereMesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 48), glassMat);
    sphereMesh.name = 'glassSphere';
    sphereMesh.position.y = centerY;
    sphereMesh.renderOrder = 20;
    group.add(sphereMesh);

    var fresnelMat = new THREE.ShaderMaterial({
      uniforms: {
        uRimColor: { value: new THREE.Color(0xDCEBFF) },
        uWarmColor: { value: new THREE.Color(0xFFE7B8) }
      },
      vertexShader: [
        'varying vec3 vNormalWorld;',
        'varying vec3 vViewDir;',
        'void main() {',
        '  vec4 worldPos = modelMatrix * vec4(position, 1.0);',
        '  vNormalWorld = normalize(mat3(modelMatrix) * normal);',
        '  vViewDir = normalize(cameraPosition - worldPos.xyz);',
        '  gl_Position = projectionMatrix * viewMatrix * worldPos;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uRimColor;',
        'uniform vec3 uWarmColor;',
        'varying vec3 vNormalWorld;',
        'varying vec3 vViewDir;',
        'void main() {',
        '  vec3 n = normalize(vNormalWorld);',
        '  vec3 v = normalize(vViewDir);',
        '  float ndotv = clamp(abs(dot(n, v)), 0.0, 1.0);',
        '  float fresnel = pow(1.0 - ndotv, 3.0);',
        '  vec3 lDir = normalize(vec3(-0.52, 0.68, 0.56));',
        '  float spec = pow(max(dot(reflect(-lDir, n), v), 0.0), 42.0);',
        '  float sheen = pow(max(dot(reflect(-normalize(vec3(-0.38, 0.52, 0.76)), n), v), 0.0), 10.0);',
        '  vec3 rDir = normalize(vec3(0.72, 0.25, 0.52));',
        '  float specWarm = pow(max(dot(reflect(-rDir, n), v), 0.0), 26.0);',
        '  vec3 col = mix(uRimColor, uWarmColor, 0.28) * fresnel * 0.90',
        '           + vec3(1.0) * (spec * 0.78 + sheen * 0.14)',
        '           + uWarmColor * specWarm * 0.30;',
        '  float alpha = clamp(fresnel * 0.56 + spec * 0.54 + sheen * 0.10 + specWarm * 0.20, 0.0, 0.84);',
        '  gl_FragColor = vec4(col, alpha);',
        '}'
      ].join('\n'),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.FrontSide
    });

    var fresnelShell = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.003, 64, 48), fresnelMat);
    fresnelShell.position.y = centerY;
    fresnelShell.renderOrder = 22;
    group.add(fresnelShell);

    var innerRim = new THREE.Mesh(
      new THREE.TorusGeometry(1.75, 0.026, 12, 64),
      new THREE.MeshBasicMaterial({
        color: 0xE6F2FF,
        transparent: true,
        opacity: 0.24,
        depthWrite: false
      })
    );
    innerRim.rotation.x = Math.PI / 2;
    innerRim.position.y = -0.90;
    innerRim.renderOrder = 21;
    group.add(innerRim);

    return group;
  }

  /* ------------------------------------------------------------------------
     3. Alas Snow Globe (Cokelat Kayu, Merah Natal, dan Emas)
     Plakat depan hanya bertuliskan: Merry Christmas
     ------------------------------------------------------------------------ */
  function createPlaqueTexture() {
    var w = 512;
    var h = 148;
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');

    var grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0.0, '#B98D26');
    grad.addColorStop(0.28, '#F5DC8E');
    grad.addColorStop(0.55, '#D4AF37');
    grad.addColorStop(0.84, '#F1D482');
    grad.addColorStop(1.0, '#9E741E');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    for (var y = 0; y < h; y += 3) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    ctx.strokeStyle = '#5C3A21';
    ctx.lineWidth = 5;
    ctx.strokeRect(16, 16, w - 32, h - 32);
    ctx.strokeStyle = 'rgba(255, 241, 214, 0.72)';
    ctx.lineWidth = 2;
    ctx.strokeRect(22, 22, w - 44, h - 44);

    ctx.fillStyle = '#4A2B12';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'italic 600 44px Georgia, "Times New Roman", serif';
    ctx.fillText('Merry Christmas', w / 2, h / 2 + 2);

    var tex = new THREE.CanvasTexture(canvas);
    if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function createBase() {
    var baseGroup = new THREE.Group();
    baseGroup.name = 'globeBase';

    var profile = [
      new THREE.Vector2(0.0, -2.22),
      new THREE.Vector2(2.14, -2.22),
      new THREE.Vector2(2.18, -2.14),
      new THREE.Vector2(2.18, -2.02),
      new THREE.Vector2(2.02, -1.94),
      new THREE.Vector2(1.86, -1.80),
      new THREE.Vector2(1.76, -1.52),
      new THREE.Vector2(1.80, -1.26),
      new THREE.Vector2(1.90, -1.08),
      new THREE.Vector2(1.84, -0.94),
      new THREE.Vector2(1.68, -0.90),
      new THREE.Vector2(0.0, -0.90)
    ];

    var woodMat = new THREE.MeshPhysicalMaterial({
      color: COLORS.deepBrown,
      roughness: 0.28,
      metalness: 0.08,
      clearcoat: 0.82,
      clearcoatRoughness: 0.16
    });

    var bodyMesh = new THREE.Mesh(new THREE.LatheGeometry(profile, 72), woodMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    baseGroup.add(bodyMesh);

    // Pita beludru merah Natal di sekeliling pinggang alas
    var redBand = new THREE.Mesh(
      new THREE.CylinderGeometry(1.802, 1.836, 0.36, 64, 1, true),
      new THREE.MeshStandardMaterial({
        color: COLORS.christmasRed,
        roughness: 0.78,
        metalness: 0.06
      })
    );
    redBand.position.y = -1.52;
    baseGroup.add(redBand);

    var goldMat = new THREE.MeshStandardMaterial({
      color: COLORS.gold,
      roughness: 0.22,
      metalness: 0.92,
      envMapIntensity: 1.45
    });

    var collarRing = new THREE.Mesh(new THREE.TorusGeometry(1.84, 0.056, 18, 72), goldMat);
    collarRing.rotation.x = Math.PI / 2;
    collarRing.position.y = -0.94;
    baseGroup.add(collarRing);

    var bandTopRing = new THREE.Mesh(new THREE.TorusGeometry(1.808, 0.025, 14, 72), goldMat);
    bandTopRing.rotation.x = Math.PI / 2;
    bandTopRing.position.y = -1.34;
    baseGroup.add(bandTopRing);

    var bandBottomRing = new THREE.Mesh(new THREE.TorusGeometry(1.842, 0.025, 14, 72), goldMat);
    bandBottomRing.rotation.x = Math.PI / 2;
    bandBottomRing.position.y = -1.70;
    baseGroup.add(bandBottomRing);

    var footRing = new THREE.Mesh(new THREE.TorusGeometry(2.14, 0.036, 16, 72), goldMat);
    footRing.rotation.x = Math.PI / 2;
    footRing.position.y = -2.10;
    baseGroup.add(footRing);

    var beadGeo = new THREE.SphereGeometry(0.034, 10, 10);
    var beadCount = 18;
    for (var i = 0; i < beadCount; i++) {
      var ang = (i / beadCount) * Math.PI * 2;
      if (Math.cos(ang) > 0.86) continue;
      var bead = new THREE.Mesh(beadGeo, goldMat);
      bead.position.set(Math.sin(ang) * 1.842, -1.52, Math.cos(ang) * 1.842);
      baseGroup.add(bead);
    }

    var plaqueAngle = Math.PI * 0.26;
    var plaqueGeo = new THREE.CylinderGeometry(1.848, 1.868, 0.30, 32, 1, true, -plaqueAngle / 2, plaqueAngle);
    var plaqueMat = new THREE.MeshStandardMaterial({
      map: createPlaqueTexture(),
      roughness: 0.26,
      metalness: 0.78,
      envMapIntensity: 1.18
    });
    var plaque = new THREE.Mesh(plaqueGeo, plaqueMat);
    plaque.position.y = -1.52;
    baseGroup.add(plaque);

    var studGeo = new THREE.SphereGeometry(0.02, 10, 10);
    [-1, 1].forEach(function (dir) {
      var a = dir * (plaqueAngle * 0.46);
      var stud = new THREE.Mesh(studGeo, goldMat);
      stud.position.set(Math.sin(a) * 1.864, -1.52, Math.cos(a) * 1.864);
      baseGroup.add(stud);
    });

    var bottomCap = new THREE.Mesh(
      new THREE.CircleGeometry(2.12, 48),
      new THREE.MeshStandardMaterial({ color: COLORS.woodDark, roughness: 0.95 })
    );
    bottomCap.rotation.x = Math.PI / 2;
    bottomCap.position.y = -2.225;
    baseGroup.add(bottomCap);

    return baseGroup;
  }

  /* ------------------------------------------------------------------------
     4. Permukaan Tanah Bersalju
     ------------------------------------------------------------------------ */
  function createSnowTexture() {
    var size = 512;
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d');

    ctx.fillStyle = '#F7FAFF';
    ctx.fillRect(0, 0, size, size);

    for (var i = 0; i < 360; i++) {
      var x = Math.random() * size;
      var y = Math.random() * size;
      var r = 10 + Math.random() * 28;
      var grad = ctx.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, Math.random() > 0.45 ? 'rgba(255,255,255,0.55)' : 'rgba(205,220,242,0.28)');
      grad.addColorStop(1, 'rgba(247,250,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (var s = 0; s < 1200; s++) {
      var sx = Math.random() * size;
      var sy = Math.random() * size;
      ctx.fillStyle = Math.random() > 0.25 ? 'rgba(255,255,255,0.92)' : 'rgba(255,241,214,0.82)';
      ctx.beginPath();
      ctx.arc(sx, sy, 0.7 + Math.random() * 1.3, 0, Math.PI * 2);
      ctx.fill();
    }

    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function createGround() {
    var group = new THREE.Group();
    group.name = 'groundGroup';

    var r = GLOBE_CONFIG.snowRadius;
    var geo = new THREE.SphereGeometry(r, 56, 28, 0, Math.PI * 2, 0, Math.PI * 0.50);
    var pos = geo.attributes.position;

    for (var i = 0; i < pos.count; i++) {
      var vx = pos.getX(i);
      var vy = pos.getY(i);
      var vz = pos.getZ(i);
      var dist = Math.sqrt(vx * vx + vz * vz);
      var rNorm = Math.min(1, dist / r);
      var domeY = (vy / r) * GLOBE_CONFIG.snowDomeHeight;
      var drift =
        Math.sin(vx * 2.2 + 0.5) * Math.cos(vz * 2.0 - 0.3) * 0.032 +
        Math.sin(vx * 4.1 - vz * 3.1) * 0.012;
      var backLift = vz < -0.1 ? Math.min(0.09, -vz * 0.10) : 0;
      pos.setY(i, domeY + drift * Math.max(0, 1 - rNorm * 0.4) + backLift);
    }
    geo.computeVertexNormals();

    var snowMat = new THREE.MeshStandardMaterial({
      map: createSnowTexture(),
      color: COLORS.snowWhite,
      roughness: 0.72,
      metalness: 0.02,
      emissive: 0x1D2840,
      emissiveIntensity: 0.12
    });

    var mound = new THREE.Mesh(geo, snowMat);
    mound.position.y = GLOBE_CONFIG.snowBaseY;
    mound.receiveShadow = true;
    group.add(mound);

    var plug = new THREE.Mesh(new THREE.CylinderGeometry(1.68, 1.56, 0.22, 48), snowMat);
    plug.position.y = GLOBE_CONFIG.snowBaseY - 0.08;
    group.add(plug);

    return group;
  }

  /* ------------------------------------------------------------------------
     5. Karakter 3D (Laki-laki & Perempuan)
     ------------------------------------------------------------------------ */
  function createFaceDetails(headGroup, headRadius, hasLashes) {
    var eyeMat = new THREE.MeshStandardMaterial({ color: 0x1E1A18, roughness: 0.16, metalness: 0.1 });
    var browMat = new THREE.MeshStandardMaterial({ color: 0x4A2E1B, roughness: 0.85 });
    var shineMat = new THREE.MeshBasicMaterial({ color: COLORS.snowWhite });
    var blushMat = new THREE.MeshStandardMaterial({
      color: COLORS.cheekBlush,
      roughness: 0.85,
      transparent: true,
      opacity: 0.56
    });
    var noseMat = new THREE.MeshStandardMaterial({ color: 0xE8B498, roughness: 0.7 });

    [-1, 1].forEach(function (side) {
      var eye = new THREE.Mesh(new THREE.SphereGeometry(headRadius * 0.12, 12, 12), eyeMat);
      eye.position.set(side * headRadius * 0.34, headRadius * 0.07, headRadius * 0.90);
      headGroup.add(eye);

      var shine = new THREE.Mesh(new THREE.SphereGeometry(headRadius * 0.042, 8, 8), shineMat);
      shine.position.set(
        side * headRadius * 0.34 + headRadius * 0.036,
        headRadius * 0.108,
        headRadius * 0.995
      );
      headGroup.add(shine);

      var brow = new THREE.Mesh(
        new THREE.BoxGeometry(headRadius * 0.16, headRadius * 0.032, headRadius * 0.025),
        browMat
      );
      brow.position.set(side * headRadius * 0.34, headRadius * 0.25, headRadius * 0.91);
      brow.rotation.z = side * -0.10;
      headGroup.add(brow);

      if (hasLashes) {
        var lash = new THREE.Mesh(
          new THREE.BoxGeometry(headRadius * 0.14, headRadius * 0.028, headRadius * 0.028),
          eyeMat
        );
        lash.position.set(side * headRadius * 0.39, headRadius * 0.15, headRadius * 0.94);
        lash.rotation.z = side * 0.32;
        headGroup.add(lash);
      }

      var blush = new THREE.Mesh(new THREE.SphereGeometry(headRadius * 0.165, 12, 12), blushMat);
      blush.scale.set(1.18, 0.65, 0.35);
      blush.position.set(side * headRadius * 0.52, -headRadius * 0.12, headRadius * 0.80);
      headGroup.add(blush);
    });

    var nose = new THREE.Mesh(new THREE.SphereGeometry(headRadius * 0.08, 10, 10), noseMat);
    nose.position.set(0, -headRadius * 0.04, headRadius * 0.97);
    headGroup.add(nose);

    var smile = new THREE.Mesh(
      new THREE.TorusGeometry(headRadius * 0.14, headRadius * 0.023, 8, 16, Math.PI * 0.82),
      new THREE.MeshStandardMaterial({ color: 0x8F4B43, roughness: 0.7 })
    );
    smile.position.set(0, -headRadius * 0.18, headRadius * 0.91);
    smile.rotation.z = Math.PI * 1.09;
    headGroup.add(smile);
  }

  function createArm(coatMat, cuffMat, mittenMat, length, radius, side) {
    var arm = new THREE.Group();

    var sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 8, 14), coatMat);
    sleeve.position.y = -(length * 0.5);
    sleeve.castShadow = true;
    arm.add(sleeve);

    var cuff = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.04, radius * 0.30, 10, 18), cuffMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -length - radius * 0.1;
    arm.add(cuff);

    var mitten = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.15, 14, 14), mittenMat);
    mitten.scale.set(1.0, 1.08, 0.92);
    mitten.position.y = -length - radius * 0.95;
    mitten.castShadow = true;
    arm.add(mitten);

    var thumb = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.48, 10, 10), mittenMat);
    thumb.position.set(-side * radius * 0.82, -length - radius * 0.65, radius * 0.25);
    arm.add(thumb);

    return arm;
  }

  function createMaleCharacter() {
    var g = new THREE.Group();
    g.name = 'maleCharacter';

    var coatMat = new THREE.MeshStandardMaterial({ color: COLORS.forestGreen, roughness: 0.66 });
    var furMat = new THREE.MeshStandardMaterial({ color: COLORS.warmCream, roughness: 0.92 });
    var scarfMat = new THREE.MeshStandardMaterial({ color: COLORS.christmasRed, roughness: 0.78 });
    var skinMat = new THREE.MeshStandardMaterial({ color: COLORS.skinLight, roughness: 0.60 });
    var pantsMat = new THREE.MeshStandardMaterial({ color: COLORS.pantsDark, roughness: 0.82 });
    var bootMat = new THREE.MeshStandardMaterial({ color: COLORS.deepBrown, roughness: 0.50 });
    var goldMat = new THREE.MeshStandardMaterial({ color: COLORS.gold, roughness: 0.24, metalness: 0.90 });
    var hairMat = new THREE.MeshStandardMaterial({ color: COLORS.hairDarkBrown, roughness: 0.82 });

    [-0.105, 0.105].forEach(function (lx) {
      var leg = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.062, 0.26, 14), pantsMat);
      leg.position.set(lx, 0.19, 0);
      leg.castShadow = true;
      g.add(leg);

      var bootBody = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.076, 0.10, 14), bootMat);
      bootBody.position.set(lx, 0.06, 0);
      bootBody.castShadow = true;
      g.add(bootBody);

      var bootToe = new THREE.Mesh(new THREE.SphereGeometry(0.074, 14, 12), bootMat);
      bootToe.scale.set(0.95, 0.68, 1.38);
      bootToe.position.set(lx, 0.045, 0.045);
      bootToe.castShadow = true;
      g.add(bootToe);

      var bootTrim = new THREE.Mesh(new THREE.TorusGeometry(0.073, 0.018, 10, 18), furMat);
      bootTrim.rotation.x = Math.PI / 2;
      bootTrim.position.set(lx, 0.11, 0);
      g.add(bootTrim);
    });

    var torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.48, 22), coatMat);
    torso.position.y = 0.50;
    torso.castShadow = true;
    g.add(torso);

    var hemFur = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.036, 12, 24), furMat);
    hemFur.rotation.x = Math.PI / 2;
    hemFur.position.y = 0.27;
    g.add(hemFur);

    var belt = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.020, 10, 24), bootMat);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 0.42;
    g.add(belt);

    var buckle = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.06, 0.024), goldMat);
    buckle.position.set(0, 0.42, 0.215);
    g.add(buckle);

    [0.34, 0.52, 0.63].forEach(function (by) {
      var btn = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 10), goldMat);
      btn.position.set(0, by, 0.202 - (by - 0.34) * 0.08);
      g.add(btn);
    });

    var shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.195, 18, 14), coatMat);
    shoulders.scale.set(1.16, 0.62, 0.92);
    shoulders.position.y = 0.69;
    g.add(shoulders);

    var scarfRing = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.052, 14, 24), scarfMat);
    scarfRing.rotation.x = Math.PI / 2;
    scarfRing.position.y = 0.74;
    scarfRing.castShadow = true;
    g.add(scarfRing);

    var scarfTail = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.22, 0.032), scarfMat);
    scarfTail.position.set(-0.08, 0.61, 0.178);
    scarfTail.rotation.z = -0.18;
    scarfTail.rotation.x = -0.12;
    g.add(scarfTail);

    var tailFringe = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.028, 0.036), goldMat);
    tailFringe.position.set(-0.10, 0.50, 0.19);
    tailFringe.rotation.z = -0.18;
    g.add(tailFringe);

    var leftArm = createArm(coatMat, furMat, scarfMat, 0.22, 0.064, -1);
    leftArm.position.set(-0.22, 0.68, 0.0);
    leftArm.rotation.z = -0.26;
    leftArm.rotation.x = -0.18;
    g.add(leftArm);

    var rightArm = createArm(coatMat, furMat, scarfMat, 0.22, 0.064, 1);
    rightArm.position.set(0.22, 0.68, 0.02);
    rightArm.rotation.z = 0.28;
    rightArm.rotation.x = -0.24;
    g.add(rightArm);

    var headGroup = new THREE.Group();
    headGroup.position.y = 0.96;

    var head = new THREE.Mesh(new THREE.SphereGeometry(0.205, 24, 20), skinMat);
    head.castShadow = true;
    headGroup.add(head);

    createFaceDetails(headGroup, 0.205, false);

    [-1, 1].forEach(function (side) {
      var ear = new THREE.Mesh(new THREE.SphereGeometry(0.044, 10, 10), skinMat);
      ear.position.set(side * 0.20, -0.01, -0.01);
      headGroup.add(ear);
    });

    var hairBack = new THREE.Mesh(
      new THREE.SphereGeometry(0.212, 20, 16, 0, Math.PI * 2, 0.2, Math.PI * 0.52),
      hairMat
    );
    hairBack.rotation.x = -0.35;
    hairBack.position.set(0, 0.02, -0.03);
    headGroup.add(hairBack);

    var hatGroup = new THREE.Group();
    hatGroup.position.y = 0.11;
    hatGroup.rotation.x = -0.14;
    hatGroup.rotation.z = -0.08;

    var hatBrim = new THREE.Mesh(new THREE.TorusGeometry(0.198, 0.048, 14, 26), furMat);
    hatBrim.rotation.x = Math.PI / 2;
    hatGroup.add(hatBrim);

    var hatCone = new THREE.Mesh(new THREE.ConeGeometry(0.185, 0.30, 22), scarfMat);
    hatCone.position.set(0, 0.15, -0.01);
    hatCone.castShadow = true;
    hatGroup.add(hatCone);

    var pom = new THREE.Mesh(new THREE.SphereGeometry(0.056, 14, 14), furMat);
    pom.position.set(-0.02, 0.30, -0.04);
    hatGroup.add(pom);

    headGroup.add(hatGroup);
    g.add(headGroup);

    return g;
  }

  function createFemaleCharacter() {
    var g = new THREE.Group();
    g.name = 'femaleCharacter';

    var coatMat = new THREE.MeshStandardMaterial({ color: COLORS.christmasRed, roughness: 0.64 });
    var furMat = new THREE.MeshStandardMaterial({ color: COLORS.snowWhite, roughness: 0.90 });
    var scarfMat = new THREE.MeshStandardMaterial({ color: COLORS.warmCream, roughness: 0.80 });
    var greenMat = new THREE.MeshStandardMaterial({ color: COLORS.forestGreen, roughness: 0.72 });
    var skinMat = new THREE.MeshStandardMaterial({ color: COLORS.skinLight, roughness: 0.58 });
    var tightsMat = new THREE.MeshStandardMaterial({ color: 0x3A2E2B, roughness: 0.86 });
    var bootMat = new THREE.MeshStandardMaterial({ color: COLORS.deepBrown, roughness: 0.50 });
    var goldMat = new THREE.MeshStandardMaterial({ color: COLORS.gold, roughness: 0.24, metalness: 0.90 });
    var hairMat = new THREE.MeshStandardMaterial({ color: COLORS.hairChestnut, roughness: 0.76 });

    [-0.088, 0.088].forEach(function (lx) {
      var leg = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.048, 0.24, 14), tightsMat);
      leg.position.set(lx, 0.17, 0);
      leg.castShadow = true;
      g.add(leg);

      var bootBody = new THREE.Mesh(new THREE.CylinderGeometry(0.060, 0.064, 0.095, 14), bootMat);
      bootBody.position.set(lx, 0.055, 0);
      bootBody.castShadow = true;
      g.add(bootBody);

      var bootToe = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 12), bootMat);
      bootToe.scale.set(0.95, 0.66, 1.32);
      bootToe.position.set(lx, 0.042, 0.036);
      g.add(bootToe);

      var trim = new THREE.Mesh(new THREE.TorusGeometry(0.061, 0.018, 10, 18), furMat);
      trim.rotation.x = Math.PI / 2;
      trim.position.set(lx, 0.102, 0);
      g.add(trim);
    });

    var skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.275, 0.48, 26), coatMat);
    skirt.position.y = 0.46;
    skirt.castShadow = true;
    g.add(skirt);

    var hemFur = new THREE.Mesh(new THREE.TorusGeometry(0.272, 0.038, 12, 28), furMat);
    hemFur.rotation.x = Math.PI / 2;
    hemFur.position.y = 0.23;
    g.add(hemFur);

    [0.34, 0.46, 0.58].forEach(function (by, idx) {
      var btn = new THREE.Mesh(new THREE.SphereGeometry(0.019, 10, 10), goldMat);
      btn.position.set(0, by, 0.235 - idx * 0.035);
      g.add(btn);
    });

    var shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.17, 18, 14), coatMat);
    shoulders.scale.set(1.12, 0.60, 0.90);
    shoulders.position.y = 0.64;
    g.add(shoulders);

    var scarf = new THREE.Mesh(new THREE.TorusGeometry(0.132, 0.048, 14, 24), scarfMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 0.68;
    scarf.castShadow = true;
    g.add(scarf);

    var scarfEnd = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.20, 0.028), scarfMat);
    scarfEnd.position.set(0.08, 0.55, 0.165);
    scarfEnd.rotation.z = 0.18;
    scarfEnd.rotation.x = -0.14;
    g.add(scarfEnd);

    var leftArm = createArm(coatMat, furMat, greenMat, 0.20, 0.056, -1);
    leftArm.position.set(-0.195, 0.63, 0.02);
    leftArm.rotation.z = -0.28;
    leftArm.rotation.x = -0.24;
    g.add(leftArm);

    var rightArm = createArm(coatMat, furMat, greenMat, 0.20, 0.056, 1);
    rightArm.position.set(0.195, 0.63, 0.0);
    rightArm.rotation.z = 0.28;
    rightArm.rotation.x = -0.15;
    g.add(rightArm);

    var headGroup = new THREE.Group();
    headGroup.position.y = 0.89;

    var head = new THREE.Mesh(new THREE.SphereGeometry(0.195, 24, 20), skinMat);
    head.castShadow = true;
    headGroup.add(head);

    createFaceDetails(headGroup, 0.195, true);

    var hairTop = new THREE.Mesh(
      new THREE.SphereGeometry(0.208, 22, 18, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hairMat
    );
    hairTop.position.set(0, 0.02, -0.02);
    headGroup.add(hairTop);

    var hairBackLong = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.18, 8, 16), hairMat);
    hairBackLong.scale.set(1.12, 1.0, 0.68);
    hairBackLong.position.set(0, -0.11, -0.11);
    headGroup.add(hairBackLong);

    [-1, 1].forEach(function (side) {
      var lock = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.14, 8, 12), hairMat);
      lock.position.set(side * 0.165, -0.08, 0.02);
      lock.rotation.z = side * 0.12;
      headGroup.add(lock);
    });

    var hatGroup = new THREE.Group();
    hatGroup.position.y = 0.11;
    hatGroup.rotation.x = -0.10;
    hatGroup.rotation.z = 0.12;

    var brim = new THREE.Mesh(new THREE.TorusGeometry(0.186, 0.044, 14, 26), furMat);
    brim.rotation.x = Math.PI / 2;
    hatGroup.add(brim);

    var cap = new THREE.Mesh(new THREE.SphereGeometry(0.182, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.58), greenMat);
    cap.scale.set(1.04, 0.92, 1.04);
    cap.position.y = 0.02;
    cap.castShadow = true;
    hatGroup.add(cap);

    var pom = new THREE.Mesh(new THREE.SphereGeometry(0.054, 14, 14), furMat);
    pom.position.set(0.04, 0.19, -0.02);
    hatGroup.add(pom);

    var berry = new THREE.Mesh(
      new THREE.SphereGeometry(0.024, 10, 10),
      new THREE.MeshStandardMaterial({ color: COLORS.christmasRed, roughness: 0.3 })
    );
    berry.position.set(-0.12, 0.03, 0.16);
    hatGroup.add(berry);

    headGroup.add(hatGroup);
    g.add(headGroup);

    return g;
  }

  function createCharacters() {
    var group = new THREE.Group();
    group.name = 'charactersGroup';

    var male = createMaleCharacter();
    var female = createFemaleCharacter();

    var maleX = -0.28;
    var maleZ = 0.20;
    var maleY = getGroundHeightAt(maleX, maleZ) - 0.025;
    male.position.set(maleX, maleY, maleZ);
    male.rotation.y = 0.22;

    var femaleX = 0.28;
    var femaleZ = 0.20;
    var femaleY = getGroundHeightAt(femaleX, femaleZ) - 0.025;
    female.position.set(femaleX, femaleY, femaleZ);
    female.rotation.y = -0.24;

    var shadowMale = createContactShadow(0.28, 0.20);
    shadowMale.position.set(maleX, maleY + 0.03, maleZ + 0.02);

    var shadowFemale = createContactShadow(0.28, 0.20);
    shadowFemale.position.set(femaleX, femaleY + 0.03, femaleZ + 0.02);

    group.add(shadowMale);
    group.add(shadowFemale);
    group.add(male);
    group.add(female);

    return group;
  }

  /* ------------------------------------------------------------------------
     6. Pohon Cemara, Bintang, dan Untaian Emas
     ------------------------------------------------------------------------ */
  function createStarTopper(outerR, innerR, glowTex) {
    var shape = new THREE.Shape();
    var points = 5;
    for (var i = 0; i < points * 2; i++) {
      var r = i % 2 === 0 ? outerR : innerR;
      var a = (i / (points * 2)) * Math.PI * 2 + Math.PI / 2;
      var x = Math.cos(a) * r;
      var y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();

    var geo = new THREE.ExtrudeGeometry(shape, {
      depth: outerR * 0.24,
      bevelEnabled: true,
      bevelThickness: outerR * 0.12,
      bevelSize: outerR * 0.08,
      bevelSegments: 2
    });
    geo.center();

    var mat = new THREE.MeshStandardMaterial({
      color: COLORS.goldBright,
      emissive: 0xFFC845,
      emissiveIntensity: 0.92,
      roughness: 0.18,
      metalness: 0.92
    });

    var star = new THREE.Mesh(geo, mat);

    if (glowTex) {
      var halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false
      }));
      halo.scale.set(outerR * 3.8, outerR * 3.8, 1);
      star.add(halo);
    }

    starToppers.push(star);
    return star;
  }

  function buildSingleTree(options, glowTex) {
    var tree = new THREE.Group();
    var scale = options.scale || 1.0;

    var trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.12, 0.30, 12),
      new THREE.MeshStandardMaterial({ color: COLORS.deepBrown, roughness: 0.92 })
    );
    trunk.position.y = 0.15;
    trunk.castShadow = true;
    tree.add(trunk);

    var snowCapMat = new THREE.MeshStandardMaterial({ color: COLORS.snowWhite, roughness: 0.78 });
    var tierSpecs = options.tiers || [
      { r: 0.62, h: 0.60, y: 0.52, color: COLORS.pineDark },
      { r: 0.50, h: 0.55, y: 0.88, color: COLORS.forestGreen },
      { r: 0.38, h: 0.50, y: 1.22, color: COLORS.forestGreen },
      { r: 0.26, h: 0.44, y: 1.52, color: COLORS.pineLight }
    ];

    tierSpecs.forEach(function (t, idx) {
      var coneGeo = new THREE.ConeGeometry(t.r, t.h, 16, 2);
      var pos = coneGeo.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        var vy = pos.getY(i);
        if (vy < -t.h * 0.32) {
          var vx = pos.getX(i);
          var vz = pos.getZ(i);
          var ang = Math.atan2(vz, vx);
          var wave = 1 + Math.sin(ang * 8 + idx * 1.3) * 0.065;
          pos.setX(i, vx * wave);
          pos.setZ(i, vz * wave);
          pos.setY(i, vy + Math.cos(ang * 8) * 0.02);
        }
      }
      coneGeo.computeVertexNormals();

      var cone = new THREE.Mesh(
        coneGeo,
        new THREE.MeshStandardMaterial({ color: t.color, roughness: 0.84 })
      );
      cone.position.y = t.y;
      cone.castShadow = true;
      cone.receiveShadow = true;
      tree.add(cone);

      var cap = new THREE.Mesh(new THREE.ConeGeometry(t.r * 0.64, t.h * 0.22, 16), snowCapMat);
      cap.position.y = t.y + t.h * 0.38;
      tree.add(cap);
    });

    // Untaian garland emas spiral khusus untuk pohon utama
    if (options.garland) {
      var garlandPts = [];
      for (var g = 0; g <= 44; g++) {
        var gu = g / 44;
        var gy = 0.30 + gu * 1.32;
        var gr = (1 - gu * 0.84) * 0.60 + 0.03;
        var ga = gu * Math.PI * 6.0;
        garlandPts.push(new THREE.Vector3(Math.cos(ga) * gr, gy, Math.sin(ga) * gr));
      }
      var garland = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(garlandPts), 64, 0.013, 6, false),
        new THREE.MeshStandardMaterial({
          color: COLORS.goldBright,
          emissive: 0x5A3D08,
          emissiveIntensity: 0.32,
          roughness: 0.24,
          metalness: 0.90
        })
      );
      tree.add(garland);
    }

    var baubleGeo = new THREE.SphereGeometry(0.044, 12, 12);
    var baubleMats = [
      new THREE.MeshStandardMaterial({ color: COLORS.christmasRed, roughness: 0.18, metalness: 0.78 }),
      new THREE.MeshStandardMaterial({ color: COLORS.goldBright, roughness: 0.16, metalness: 0.88 }),
      new THREE.MeshStandardMaterial({ color: COLORS.snowWhite, roughness: 0.22, metalness: 0.62 })
    ];
    var bulbGeo = new THREE.SphereGeometry(0.025, 10, 10);
    var ornamentCount = options.ornamentCount || 18;
    var maxH = options.topY || 1.72;

    for (var b = 0; b < ornamentCount; b++) {
      var u = b / ornamentCount;
      var by = 0.34 + u * (maxH - 0.56);
      var br = (1 - u * 0.82) * tierSpecs[0].r * 0.90 + 0.03;
      var ba = b * 2.39996;

      if (b % 2 === 0) {
        var bauble = new THREE.Mesh(baubleGeo, baubleMats[b % baubleMats.length]);
        bauble.position.set(Math.cos(ba) * br, by, Math.sin(ba) * br);
        tree.add(bauble);
      } else {
        var baseCol = b % 3 === 1 ? 0xFFE39E : 0xFFF1D6;
        var bulb = new THREE.Mesh(bulbGeo, new THREE.MeshBasicMaterial({ color: baseCol }));
        bulb.position.set(Math.cos(ba) * (br + 0.015), by, Math.sin(ba) * (br + 0.015));
        bulb.userData.phase = b * 1.1 + (options.phaseOffset || 0);
        bulb.userData.baseColor = new THREE.Color(baseCol);

        var sprite = new THREE.Sprite(new THREE.SpriteMaterial({
          map: glowTex,
          blending: THREE.AdditiveBlending,
          transparent: true,
          depthWrite: false
        }));
        sprite.scale.set(0.19, 0.19, 1);
        bulb.add(sprite);

        tree.add(bulb);
        fairyBulbs.push(bulb);
      }
    }

    if (options.star) {
      var starSize = options.starSize || 0.16;
      var star = createStarTopper(starSize, starSize * 0.44, glowTex);
      star.position.y = maxH + starSize * 0.65;
      tree.add(star);
    }

    tree.scale.setScalar(scale);
    return tree;
  }

  function createChristmasTrees(glowTex) {
    var group = new THREE.Group();
    group.name = 'christmasTreesGroup';

    var mainTree = buildSingleTree({
      scale: 1.0,
      garland: true,
      ornamentCount: 22,
      star: true,
      starSize: 0.17,
      topY: 1.76,
      phaseOffset: 0
    }, glowTex);
    mainTree.position.set(0.0, getGroundHeightAt(0.0, -0.74) - 0.05, -0.74);
    group.add(mainTree);

    var leftTree = buildSingleTree({
      scale: 0.72,
      ornamentCount: 12,
      star: true,
      starSize: 0.12,
      topY: 1.46,
      phaseOffset: 1.8,
      tiers: [
        { r: 0.58, h: 0.58, y: 0.48, color: COLORS.pineDark },
        { r: 0.44, h: 0.52, y: 0.84, color: COLORS.forestGreen },
        { r: 0.30, h: 0.48, y: 1.18, color: COLORS.pineLight }
      ]
    }, glowTex);
    leftTree.position.set(-0.94, getGroundHeightAt(-0.94, -0.44) - 0.05, -0.44);
    group.add(leftTree);

    var rightTree = buildSingleTree({
      scale: 0.64,
      ornamentCount: 10,
      star: true,
      starSize: 0.12,
      topY: 1.46,
      phaseOffset: 3.1,
      tiers: [
        { r: 0.58, h: 0.58, y: 0.48, color: COLORS.pineDark },
        { r: 0.44, h: 0.52, y: 0.84, color: COLORS.forestGreen },
        { r: 0.30, h: 0.48, y: 1.18, color: COLORS.pineLight }
      ]
    }, glowTex);
    rightTree.position.set(0.94, getGroundHeightAt(0.94, -0.44) - 0.05, -0.44);
    group.add(rightTree);

    interiorLight = new THREE.PointLight(0xFFD27D, 0.96, 4.8, 1.7);
    interiorLight.position.set(0.0, getGroundHeightAt(0.0, -0.74) + 1.55, -0.49);
    group.add(interiorLight);

    return group;
  }

  /* ------------------------------------------------------------------------
     7. Hadiah Natal, Boneka Salju Mini, Lentera Klasik, dan Lampu Dekoratif
     ------------------------------------------------------------------------ */
  function createGiftBox(w, h, d, boxColor, ribbonColor) {
    var gift = new THREE.Group();

    var boxMat = new THREE.MeshStandardMaterial({ color: boxColor, roughness: 0.44, metalness: 0.08 });
    var box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), boxMat);
    box.position.y = h / 2;
    box.castShadow = true;
    box.receiveShadow = true;
    gift.add(box);

    var lid = new THREE.Mesh(new THREE.BoxGeometry(w + 0.022, h * 0.25, d + 0.022), boxMat);
    lid.position.y = h * 0.90;
    gift.add(lid);

    var ribMat = new THREE.MeshStandardMaterial({ color: ribbonColor, roughness: 0.26, metalness: 0.78 });
    var t = Math.max(0.026, Math.min(w, d) * 0.14);

    var ribX = new THREE.Mesh(new THREE.BoxGeometry(w + 0.032, h * 1.04, t), ribMat);
    ribX.position.y = h * 0.51;
    gift.add(ribX);

    var ribZ = new THREE.Mesh(new THREE.BoxGeometry(t, h * 1.04, d + 0.032), ribMat);
    ribZ.position.y = h * 0.51;
    gift.add(ribZ);

    var loopGeo = new THREE.TorusGeometry(Math.min(w, d) * 0.20, 0.016, 10, 20);
    [Math.PI * 0.25, -Math.PI * 0.25].forEach(function (ry) {
      var loop = new THREE.Mesh(loopGeo, ribMat);
      loop.position.y = h * 1.05;
      loop.rotation.y = ry;
      loop.rotation.x = Math.PI * 0.36;
      gift.add(loop);
    });

    return gift;
  }

  function createMiniSnowman() {
    var sm = new THREE.Group();
    sm.name = 'miniSnowman';

    var snowMat = new THREE.MeshStandardMaterial({ color: COLORS.snowWhite, roughness: 0.80 });
    var redMat = new THREE.MeshStandardMaterial({ color: COLORS.christmasRed, roughness: 0.76 });
    var coalMat = new THREE.MeshStandardMaterial({ color: COLORS.coalDark, roughness: 0.45 });
    var carrotMat = new THREE.MeshStandardMaterial({ color: COLORS.carrotOrange, roughness: 0.65 });
    var goldMat = new THREE.MeshStandardMaterial({ color: COLORS.gold, roughness: 0.28, metalness: 0.85 });

    var bottom = new THREE.Mesh(new THREE.SphereGeometry(0.165, 18, 16), snowMat);
    bottom.position.y = 0.15;
    bottom.scale.set(1.0, 0.92, 1.0);
    bottom.castShadow = true;
    sm.add(bottom);

    var mid = new THREE.Mesh(new THREE.SphereGeometry(0.125, 18, 16), snowMat);
    mid.position.y = 0.34;
    mid.castShadow = true;
    sm.add(mid);

    var head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 18, 16), snowMat);
    head.position.y = 0.50;
    head.castShadow = true;
    sm.add(head);

    var scarf = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.025, 10, 18), redMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 0.43;
    sm.add(scarf);

    var scarfTail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.11, 0.018), redMat);
    scarfTail.position.set(0.055, 0.37, 0.095);
    scarfTail.rotation.z = 0.22;
    sm.add(scarfTail);

    // Hidung wortel
    var nose = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.095, 10), carrotMat);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 0.495, 0.115);
    sm.add(nose);

    // Mata & kancing arang
    [-0.032, 0.032].forEach(function (ex) {
      var eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), coalMat);
      eye.position.set(ex, 0.525, 0.085);
      sm.add(eye);
    });

    [0.37, 0.31, 0.22].forEach(function (by, idx) {
      var btn = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), coalMat);
      btn.position.set(0, by, idx === 2 ? 0.155 : 0.12);
      sm.add(btn);
    });

    // Topi kecil hitam ber-pita emas
    var hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.018, 16), coalMat);
    hatBrim.position.y = 0.58;
    sm.add(hatBrim);

    var hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.074, 0.024, 16), goldMat);
    hatBand.position.y = 0.60;
    sm.add(hatBand);

    var hatTop = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.09, 16), coalMat);
    hatTop.position.y = 0.645;
    sm.add(hatTop);

    return sm;
  }

  function createLampPost(glowTex) {
    var lamp = new THREE.Group();
    lamp.name = 'miniLampPost';

    var postMat = new THREE.MeshStandardMaterial({
      color: COLORS.deepBrown,
      roughness: 0.42,
      metalness: 0.45
    });
    var goldMat = new THREE.MeshStandardMaterial({
      color: COLORS.gold,
      roughness: 0.28,
      metalness: 0.86
    });

    var foot = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, 0.12, 12), postMat);
    foot.position.y = 0.06;
    lamp.add(foot);

    var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.036, 0.78, 12), postMat);
    pole.position.y = 0.48;
    pole.castShadow = true;
    lamp.add(pole);

    var collar = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.042, 0.05, 12), goldMat);
    collar.position.y = 0.86;
    lamp.add(collar);

    var glassBulb = new THREE.Mesh(
      new THREE.CylinderGeometry(0.072, 0.058, 0.15, 6),
      new THREE.MeshBasicMaterial({ color: 0xFFE9AE })
    );
    glassBulb.position.y = 0.955;
    lamp.add(glassBulb);

    var cap = new THREE.Mesh(new THREE.ConeGeometry(0.105, 0.095, 6), postMat);
    cap.position.y = 1.07;
    lamp.add(cap);

    var halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false
    }));
    halo.scale.set(0.68, 0.68, 1);
    halo.position.y = 0.96;
    lamp.add(halo);

    lanternLight = new THREE.PointLight(0xFFD584, 0.68, 3.2, 2.0);
    lanternLight.position.set(0, 0.96, 0);
    lamp.add(lanternLight);

    return lamp;
  }

  function createDecorations(glowTex) {
    var group = new THREE.Group();
    group.name = 'decorationsGroup';

    var giftSpecs = [
      { x: -0.78, z: 0.62, w: 0.27, h: 0.21, d: 0.25, rot: 0.36, box: COLORS.christmasRed, rib: COLORS.goldBright },
      { x: 0.56, z: 0.72, w: 0.24, h: 0.20, d: 0.22, rot: -0.28, box: COLORS.forestGreen, rib: COLORS.goldBright },
      { x: 1.12, z: -0.02, w: 0.21, h: 0.17, d: 0.20, rot: 0.48, box: COLORS.gold, rib: COLORS.christmasRed },
      { x: -1.12, z: 0.04, w: 0.24, h: 0.19, d: 0.22, rot: -0.42, box: COLORS.warmCream, rib: COLORS.christmasRed },
      { x: -0.02, z: 0.86, w: 0.20, h: 0.15, d: 0.18, rot: 0.20, box: COLORS.deepBrown, rib: COLORS.goldBright }
    ];

    giftSpecs.forEach(function (gs) {
      var gift = createGiftBox(gs.w, gs.h, gs.d, gs.box, gs.rib);
      gift.position.set(gs.x, getGroundHeightAt(gs.x, gs.z) - 0.025, gs.z);
      gift.rotation.y = gs.rot;
      group.add(gift);
    });

    // Lentera klasik di kiri
    var lampPost = createLampPost(glowTex);
    lampPost.position.set(-0.88, getGroundHeightAt(-0.88, 0.26) - 0.03, 0.26);
    group.add(lampPost);

    // Boneka salju mini di kanan (menyeimbangkan komposisi)
    var snowman = createMiniSnowman();
    var smX = 0.88;
    var smZ = 0.32;
    snowman.position.set(smX, getGroundHeightAt(smX, smZ) - 0.03, smZ);
    snowman.rotation.y = -0.42;
    group.add(snowman);

    var bulbGeo = new THREE.SphereGeometry(0.028, 10, 10);
    for (var i = 0; i < 10; i++) {
      var ang = (i / 10) * Math.PI * 2 + 0.18;
      var px = Math.cos(ang) * 1.38;
      var pz = Math.sin(ang) * 1.38;
      var bulb = new THREE.Mesh(bulbGeo, new THREE.MeshBasicMaterial({ color: 0xFFE8B0 }));
      bulb.position.set(px, getGroundHeightAt(px, pz) + 0.026, pz);
      bulb.userData.phase = i * 0.85;
      bulb.userData.baseColor = new THREE.Color(0xFFE8B0);
      group.add(bulb);
      fairyBulbs.push(bulb);
    }

    return group;
  }

  /* ------------------------------------------------------------------------
     8. Perakitan Snow Globe
     ------------------------------------------------------------------------ */
  function createSnowGlobe() {
    var glowTex = createGlowSpriteTexture('rgba(255, 241, 214, 0.96)', 'rgba(212, 175, 55, 0.36)');

    snowGlobeRoot = new THREE.Group();
    snowGlobeRoot.name = 'snowGlobeRoot';

    globeGroup = new THREE.Group();
    globeGroup.name = 'globeGroup';

    groundGroup = createGround();
    charactersGroup = createCharacters();

    globeGroup.add(groundGroup);
    globeGroup.add(charactersGroup);
    globeGroup.add(createChristmasTrees(glowTex));
    globeGroup.add(createDecorations(glowTex));

    globeBase = createBase();
    glassSphere = createGlassSphere();

    snowGlobeRoot.add(globeGroup);
    snowGlobeRoot.add(globeBase);
    snowGlobeRoot.add(glassSphere);

    snowGlobeRoot.rotation.x = currentRotationX;
    snowGlobeRoot.rotation.y = currentRotationY;

    scene.add(snowGlobeRoot);
  }

  /* ------------------------------------------------------------------------
     9. Sistem Partikel & Animasi Salju
     ------------------------------------------------------------------------ */
  function createSnowflakeTexture() {
    var size = 64;
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d');
    var grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.45, 'rgba(245, 250, 255, 0.85)');
    grad.addColorStop(0.80, 'rgba(220, 234, 255, 0.25)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    return new THREE.CanvasTexture(canvas);
  }

  function randomPointInsideGlobe(preferTop) {
    var maxR = GLOBE_CONFIG.innerRadius - 0.14;
    for (var attempt = 0; attempt < 25; attempt++) {
      var u = Math.random();
      var theta = Math.random() * Math.PI * 2;
      var phi = preferTop ? Math.acos(0.15 + u * 0.85) : Math.acos(1 - u * 1.45);
      var r = Math.cbrt(Math.random()) * maxR;

      var x = r * Math.sin(phi) * Math.cos(theta);
      var y = GLOBE_CONFIG.sphereCenterY + r * Math.cos(phi);
      var z = r * Math.sin(phi) * Math.sin(theta);

      if (y > getGroundHeightAt(x, z) + 0.06 && y < GLOBE_CONFIG.sphereCenterY + maxR) {
        return { x: x, y: y, z: z };
      }
    }
    return { x: 0, y: GLOBE_CONFIG.sphereCenterY + 1.1, z: 0 };
  }

  function initSnowParticles() {
    snowCount = window.innerWidth <= 768 ? 280 : 380;

    snowPositions = new Float32Array(snowCount * 3);
    snowRestPositions = new Float32Array(snowCount * 3);
    snowVelocities = new Float32Array(snowCount);
    snowDrifts = new Float32Array(snowCount * 2);
    snowSizes = new Float32Array(snowCount);

    for (var i = 0; i < snowCount; i++) {
      var i3 = i * 3;
      var pt = randomPointInsideGlobe(false);

      snowRestPositions[i3] = pt.x;
      snowRestPositions[i3 + 1] = pt.y;
      snowRestPositions[i3 + 2] = pt.z;

      snowPositions[i3] = pt.x;
      snowPositions[i3 + 1] = pt.y;
      snowPositions[i3 + 2] = pt.z;

      snowVelocities[i] = 0.42 + Math.random() * 0.62;
      snowDrifts[i * 2] = Math.random() * Math.PI * 2;
      snowDrifts[i * 2 + 1] = 0.14 + Math.random() * 0.24;
      snowSizes[i] = 0.055 + Math.random() * 0.085;
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(snowSizes, 1));

    var mat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: createSnowflakeTexture() },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uOpacity: { value: 0.72 }
      },
      vertexShader: [
        'attribute float aSize;',
        'uniform float uPixelRatio;',
        'void main() {',
        '  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);',
        '  gl_PointSize = aSize * uPixelRatio * (340.0 / max(1.0, -mvPosition.z));',
        '  gl_Position = projectionMatrix * mvPosition;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform sampler2D uMap;',
        'uniform float uOpacity;',
        'void main() {',
        '  vec4 tex = texture2D(uMap, gl_PointCoord);',
        '  float alpha = tex.a * uOpacity;',
        '  if (alpha < 0.02) discard;',
        '  gl_FragColor = vec4(tex.rgb, alpha);',
        '}'
      ].join('\n'),
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending
    });

    snowParticles = new THREE.Points(geo, mat);
    snowParticles.name = 'snowParticles';
    snowParticles.renderOrder = 14;
    globeGroup.add(snowParticles);

    isSnowing = false;
    snowState = 'diam';
    snowTimer = 0;
  }

  function activateSnowfall() {
    if (!isSnowing) {
      isSnowing = true;
      snowTimer = 0;
      snowState = 'turun';
      if (snowParticles && snowParticles.material && snowParticles.material.uniforms.uOpacity) {
        snowParticles.material.uniforms.uOpacity.value = 0.92;
      }
    }
  }

  function updateSnowfall(deltaTime) {
    if (!snowParticles) return;

    var posAttr = snowParticles.geometry.attributes.position;
    var i;
    var i3;

    if (isSnowing && snowState === 'turun') {
      snowTimer += deltaTime;

      for (i = 0; i < snowCount; i++) {
        i3 = i * 3;
        var px = snowPositions[i3];
        var py = snowPositions[i3 + 1];
        var pz = snowPositions[i3 + 2];

        var speed = snowVelocities[i];
        var phase = snowDrifts[i * 2];
        var amp = snowDrifts[i * 2 + 1];

        py -= speed * deltaTime;
        px += Math.sin(elapsedTime * 1.6 + phase) * amp * deltaTime;
        pz += Math.cos(elapsedTime * 1.3 + phase * 1.1) * amp * deltaTime;

        var floorY = getGroundHeightAt(px, pz) + 0.04;
        var maxRAtY = getInnerRadiusAtY(py, 0.14);
        var horizDist = Math.sqrt(px * px + pz * pz);

        if (py <= floorY || maxRAtY <= 0.1) {
          var respawn = randomPointInsideGlobe(true);
          px = respawn.x;
          py = respawn.y;
          pz = respawn.z;
        } else if (horizDist > maxRAtY) {
          var ratio = maxRAtY / horizDist;
          px *= ratio;
          pz *= ratio;
        }

        snowPositions[i3] = px;
        snowPositions[i3 + 1] = py;
        snowPositions[i3 + 2] = pz;
      }

      posAttr.needsUpdate = true;

      if (snowTimer >= SHAKE_CONFIG.snowDuration) {
        isSnowing = false;
        snowState = 'mengendap';
      }
    } else if (!isSnowing && snowState === 'mengendap') {
      var settled = true;
      var ease = 1 - Math.exp(-deltaTime * 2.1);

      for (i = 0; i < snowCount; i++) {
        i3 = i * 3;
        var dx = snowRestPositions[i3] - snowPositions[i3];
        var dy = snowRestPositions[i3 + 1] - snowPositions[i3 + 1];
        var dz = snowRestPositions[i3 + 2] - snowPositions[i3 + 2];

        if (Math.abs(dx) > 0.008 || Math.abs(dy) > 0.008 || Math.abs(dz) > 0.008) {
          snowPositions[i3] += dx * ease;
          snowPositions[i3 + 1] += dy * ease;
          snowPositions[i3 + 2] += dz * ease;
          settled = false;
        } else {
          snowPositions[i3] = snowRestPositions[i3];
          snowPositions[i3 + 1] = snowRestPositions[i3 + 1];
          snowPositions[i3 + 2] = snowRestPositions[i3 + 2];
        }
      }

      posAttr.needsUpdate = true;

      var opUniform = snowParticles.material.uniforms.uOpacity;
      if (opUniform) {
        opUniform.value += (0.72 - opUniform.value) * Math.min(1, deltaTime * 2.5);
      }

      if (settled) {
        snowState = 'diam';
        if (opUniform) opUniform.value = 0.72;
      }
    }
  }

  /* ------------------------------------------------------------------------
     10. Interaksi Rotasi Swipe / Drag
     ------------------------------------------------------------------------ */
  function setupSwipeInteraction() {
    if (!containerEl) return;

    containerEl.addEventListener('pointerdown', function (e) {
      if (activePointerId !== null && activePointerId !== e.pointerId) return;
      activePointerId = e.pointerId;

      if (containerEl.setPointerCapture) {
        try {
          containerEl.setPointerCapture(e.pointerId);
        } catch (err) {
          // Abaikan
        }
      }

      requestMotionPermissionOnInteraction();

      isDragging = true;
      previousX = e.clientX;
      previousY = e.clientY;
      containerEl.classList.add('is-dragging');
    });

    containerEl.addEventListener('pointermove', function (e) {
      if (!isDragging || e.pointerId !== activePointerId) return;

      var deltaX = e.clientX - previousX;
      var deltaY = e.clientY - previousY;

      targetRotationY += deltaX * ROTATION_CONFIG.sensitivity;
      targetRotationX += deltaY * ROTATION_CONFIG.sensitivity;

      if (targetRotationX < ROTATION_CONFIG.minX) targetRotationX = ROTATION_CONFIG.minX;
      if (targetRotationX > ROTATION_CONFIG.maxX) targetRotationX = ROTATION_CONFIG.maxX;

      previousX = e.clientX;
      previousY = e.clientY;
    });

    function endDrag(e) {
      if (e.pointerId !== activePointerId) return;
      if (containerEl.releasePointerCapture) {
        try {
          containerEl.releasePointerCapture(e.pointerId);
        } catch (err) {
          // Abaikan
        }
      }
      isDragging = false;
      activePointerId = null;
      containerEl.classList.remove('is-dragging');
    }

    containerEl.addEventListener('pointerup', endDrag);
    containerEl.addEventListener('pointercancel', endDrag);
    containerEl.addEventListener('pointerleave', function (e) {
      if (isDragging && e.pointerId === activePointerId && !containerEl.hasPointerCapture(e.pointerId)) {
        endDrag(e);
      }
    });
  }

  /* ------------------------------------------------------------------------
     11. Deteksi Gerakan Shake (DeviceMotion API)
     ------------------------------------------------------------------------ */
  function attachMotionListener() {
    if (motionListenerAttached) return;
    window.addEventListener('devicemotion', handleDeviceMotion, { passive: true });
    motionListenerAttached = true;
  }

  function requestMotionPermissionOnInteraction() {
    if (!motionAvailable || permissionRequested) return;
    if (typeof window.DeviceMotionEvent.requestPermission !== 'function') return;

    permissionRequested = true;
    try {
      var promise = window.DeviceMotionEvent.requestPermission();
      if (promise && typeof promise.then === 'function') {
        promise
          .then(function (result) {
            if (result === 'granted') {
              motionPermission = true;
              attachMotionListener();
              setSensorStatus('', false);
            } else {
              motionPermission = false;
              setSensorStatus('Izin sensor gerak tidak diberikan. Fitur shake tidak dapat digunakan.', true);
            }
          })
          .catch(function () {
            motionPermission = false;
            setSensorStatus('Izin sensor gerak tidak diberikan. Fitur shake tidak dapat digunakan.', true);
          });
      }
    } catch (err) {
      motionPermission = false;
      setSensorStatus('Izin sensor gerak tidak diberikan. Fitur shake tidak dapat digunakan.', true);
    }
  }

  function setupShakeDetection() {
    if (typeof window.DeviceMotionEvent === 'undefined') {
      motionAvailable = false;
      motionPermission = false;
      setSensorStatus('Sensor gerak tidak tersedia di perangkat/browser ini. Rotasi swipe/drag tetap aktif.', true);
      return;
    }

    motionAvailable = true;

    if (typeof window.DeviceMotionEvent.requestPermission === 'function') {
      motionPermission = false;
      setSensorStatus('Sentuh layar untuk mengizinkan sensor gerak agar fitur shake aktif.', true);
    } else {
      motionPermission = true;
      attachMotionListener();
      setSensorStatus('', false);
    }
  }

  function handleDeviceMotion(event) {
    if (!motionAvailable || !motionPermission) return;

    var acc = event.acceleration;
    var hasLinear = acc && acc.x !== null && acc.y !== null && acc.z !== null;
    if (!hasLinear) {
      acc = event.accelerationIncludingGravity;
    }
    if (!acc || acc.x === null || acc.y === null || acc.z === null) return;

    var ax = acc.x;
    var ay = acc.y;
    var az = acc.z;

    if (previousAccelerationX === null) {
      previousAccelerationX = ax;
      previousAccelerationY = ay;
      previousAccelerationZ = az;
      return;
    }

    var dx = ax - previousAccelerationX;
    var dy = ay - previousAccelerationY;
    var dz = az - previousAccelerationZ;

    previousAccelerationX = ax;
    previousAccelerationY = ay;
    previousAccelerationZ = az;

    var shakeMagnitude = Math.sqrt(dx * dx + dy * dy + dz * dz);
    var currentTime = Date.now();

    if (
      shakeMagnitude > SHAKE_CONFIG.threshold &&
      currentTime - lastShakeTime > SHAKE_CONFIG.cooldown
    ) {
      lastShakeTime = currentTime;
      activateSnowfall();
    }
  }

  /* ------------------------------------------------------------------------
     12. Responsivitas Layar
     ------------------------------------------------------------------------ */
  function handleResize() {
    if (!renderer || !camera) return;

    var width = Math.max(1, window.innerWidth);
    var height = Math.max(1, window.innerHeight);
    var aspect = width / height;
    var isSmartphone = width <= 768 || aspect < 0.78;

    var pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);

    camera.aspect = aspect;

    var vFovRad = THREE.MathUtils.degToRad(camera.fov);
    var tanHalfV = Math.tan(vFovRad / 2);

    globeScale = isSmartphone ? 0.88 : 0.94;
    if (height < 580 && !isSmartphone) {
      globeScale = Math.max(0.75, (height / 660) * 0.94);
    }

    var halfWidthNeeded = (isSmartphone ? 2.65 : 2.95) * globeScale;
    var halfHeightNeeded = (isSmartphone ? 3.30 : 3.35) * globeScale;

    var zForWidth = halfWidthNeeded / (tanHalfV * aspect);
    var zForHeight = halfHeightNeeded / tanHalfV;
    var camZ = Math.max(zForWidth, zForHeight);

    camera.position.set(0, 0.30, camZ);
    camera.lookAt(0, 0.08, 0);
    camera.updateProjectionMatrix();

    baseGlobeOffsetY = isSmartphone ? -0.14 : -0.18;
    if (snowGlobeRoot) {
      snowGlobeRoot.scale.setScalar(globeScale);
      snowGlobeRoot.position.y = baseGlobeOffsetY;
    }

    if (snowParticles && snowParticles.material && snowParticles.material.uniforms.uPixelRatio) {
      snowParticles.material.uniforms.uPixelRatio.value = pixelRatio;
    }
  }

  /* ------------------------------------------------------------------------
     13. Animation Loop
     ------------------------------------------------------------------------ */
  function updateDecorations(time) {
    for (var i = 0; i < starToppers.length; i++) {
      var star = starToppers[i];
      star.rotation.y = time * 0.45 + i;
      if (star.material) {
        star.material.emissiveIntensity = 0.84 + Math.sin(time * 2.5 + i) * 0.18;
      }
    }

    for (var b = 0; b < fairyBulbs.length; b++) {
      var bulb = fairyBulbs[b];
      var twinkle = 0.62 + 0.38 * Math.sin(time * 3.2 + (bulb.userData.phase || 0));
      bulb.material.color.copy(bulb.userData.baseColor).multiplyScalar(twinkle);
    }

    if (interiorLight) {
      interiorLight.intensity = 0.94 + Math.sin(time * 2.8) * 0.16;
    }

    if (lanternLight) {
      lanternLight.intensity = 0.66 + Math.sin(time * 4.1 + 0.7) * 0.10;
    }
  }

  function animate() {
    if (!isPageActive) return;
    requestAnimationFrame(animate);

    var deltaTime = Math.min(0.05, Math.max(0.001, clock.getDelta()));
    elapsedTime += deltaTime;

    var lerpFactor = 1 - Math.exp(-ROTATION_CONFIG.smoothing * deltaTime);
    currentRotationX += (targetRotationX - currentRotationX) * lerpFactor;
    currentRotationY += (targetRotationY - currentRotationY) * lerpFactor;

    if (snowGlobeRoot) {
      snowGlobeRoot.rotation.x = currentRotationX;
      snowGlobeRoot.rotation.y = currentRotationY;
      snowGlobeRoot.position.y = baseGlobeOffsetY + Math.sin(elapsedTime * 1.0) * 0.032;
    }

    updateSnowfall(deltaTime);
    updateDecorations(elapsedTime);

    renderer.render(scene, camera);
  }

  /* ------------------------------------------------------------------------
     14. Inisialisasi Aplikasi
     ------------------------------------------------------------------------ */
  function startApp() {
    containerEl = document.getElementById('globe-container');
    canvasEl = document.getElementById('globe-canvas');
    statusEl = document.getElementById('sensor-status');
    fallbackEl = document.getElementById('fallback-message');

    initNightSkyElements();

    if (typeof window.THREE === 'undefined') {
      showFallback('Visualisasi 3D tidak dapat dimuat karena library Three.js tidak tersedia.');
      return;
    }

    try {
      initScene();
      createSnowGlobe();
      initSnowParticles();
      setupSwipeInteraction();
      setupShakeDetection();
      handleResize();

      window.addEventListener('resize', handleResize, { passive: true });
      window.addEventListener('orientationchange', function () {
        setTimeout(handleResize, 120);
      }, { passive: true });

      document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
          isPageActive = false;
        } else {
          isPageActive = true;
          clock.getDelta();
          requestAnimationFrame(animate);
        }
      });

      renderer.render(scene, camera);
      requestAnimationFrame(animate);
    } catch (err) {
      console.error('Merry Christmas error:', err);
      showFallback('Visualisasi 3D tidak dapat dijalankan pada perangkat atau browser ini.');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startApp);
  } else {
    startApp();
  }
})();
