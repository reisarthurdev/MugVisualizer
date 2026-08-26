/* =========================================================
   Bug Mug — página inicial
   Colunas de fundo com as amostras (assets/samples/) subindo e
   descendo alternadamente, e uma caneca 3D decorativa girando
   sozinha na faixa "sobre" mais abaixo na página.
   ========================================================= */
(function () {
  "use strict";

  /* Clicar na logo já estando na home: rola suavemente pro topo em
     vez de recarregar a página inteira de novo. */
  var brandLink = document.querySelector(".navbar .brand");
  if (brandLink) {
    brandLink.addEventListener("click", function (e) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  /* ---------------------------------------------------------
     Colunas de imagens no fundo do hero
     --------------------------------------------------------- */
  var COLUMN_COUNT = 6;

  function buildColumns(container, files) {
    container.innerHTML = "";
    if (!files || !files.length) return;

    for (var c = 0; c < COLUMN_COUNT; c++) {
      var col = document.createElement("div");
      col.className = "bg-column" + (c % 2 === 0 ? " scroll-up" : " scroll-down");

      /* embaralha uma cópia da lista por coluna pra não ficarem repetidas
         na mesma posição, e repete a lista pra dar loop contínuo */
      var pick = files.slice().sort(function () { return Math.random() - 0.5; });
      var track = document.createElement("div");
      track.className = "bg-column-track";

      /* duplica a sequência (2x) — necessário pro loop infinito por CSS */
      for (var rep = 0; rep < 2; rep++) {
        pick.forEach(function (name) {
          var img = document.createElement("img");
          img.src = "assets/samples/" + name;
          img.loading = "lazy";
          img.alt = "";
          track.appendChild(img);
        });
      }

      col.appendChild(track);
      container.appendChild(col);
    }
  }

  var bgColumns = document.getElementById("bgColumns");
  if (bgColumns) {
    fetch("assets/samples/manifest.json", { cache: "no-store" })
      .then(function (res) { return res.json(); })
      .then(function (files) { buildColumns(bgColumns, files); })
      .catch(function () { /* sem amostras — o hero fica só com a logo */ });
  }

  /* ---------------------------------------------------------
     Caneca 3D — o mesmo modelo do preview do editor (mug3d.js).
     Se já existe um desenho salvo pelo editor (localStorage),
     usa a mesma arte como textura; senão fica com a cor sólida.
     --------------------------------------------------------- */
  var mugBox = document.getElementById("homeMugViewer");
  if (mugBox && window.THREE && window.BugMug3D) {
    var scene = new THREE.Scene();
    scene.background = null; /* transparente — acompanha o CSS/tema */

    var camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    camera.position.set(0, 0.05, 3.5);
    camera.lookAt(0, 0, 0);

    var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mugBox.appendChild(renderer.domElement);

    var key = new THREE.DirectionalLight(0xffffff, 1.15);
    key.position.set(2.4, 3.2, 3.2);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 10;
    key.shadow.camera.left = -3;
    key.shadow.camera.right = 3;
    key.shadow.camera.top = 3;
    key.shadow.camera.bottom = -3;
    key.shadow.bias = -0.0015;
    scene.add(key);
    var fill = new THREE.DirectionalLight(0xffffff, 0.4);
    fill.position.set(-4, 1, -2);
    scene.add(fill);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x2b2f33, 0.55));

    /* mesma sombra do preview do editor: uma sombra projetada
       (dinâmica, vem da luz principal) + uma mancha de contato
       bem coladinha na base, pra reforçar o "peso" da caneca */
    var HOME_BODY_HEIGHT = 1.18; // caneca da home um pouco maior que a do editor (1.0)
    var mugBottomY = -HOME_BODY_HEIGHT / 2;
    var ground = new THREE.Mesh(
      new THREE.PlaneGeometry(8, 8),
      new THREE.ShadowMaterial({ opacity: 0.4 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = mugBottomY - 0.002;
    ground.receiveShadow = true;
    scene.add(ground);

    var contact = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 1.7),
      new THREE.MeshBasicMaterial({
        map: window.BugMug3D.makeSoftShadowTexture(THREE),
        transparent: true,
        depthWrite: false
      })
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = mugBottomY - 0.001;
    scene.add(contact);

    var saved = window.BugMug3D.loadSavedDesign();

    function addMugToScene(texture, artAspect) {
      var built = window.BugMug3D.buildMug({
        THREE: THREE,
        bodyHeight: HOME_BODY_HEIGHT,
        artAspect: artAspect || (2000 / 900),
        gapDeg: 65,
        texture: texture || null
      });
      scene.add(built.group);
      return built.group;
    }

    var group;
    if (saved && saved.dataUrl) {
      /* carrega a arte salva pelo editor como textura da caneca */
      var loader = new THREE.TextureLoader();
      loader.load(saved.dataUrl, function (tex) {
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.minFilter = THREE.LinearFilter;
        group = addMugToScene(tex, (saved.w && saved.h) ? saved.w / saved.h : (2000 / 900));
      }, undefined, function () {
        /* falhou carregar a arte salva — mostra a caneca lisa mesmo */
        group = addMugToScene(null);
      });
    } else {
      group = addMugToScene(null);
    }

    function resize() {
      var w = mugBox.clientWidth || 320;
      var h = mugBox.clientHeight || 320;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    }
    resize();
    window.addEventListener("resize", resize);

    /* ---------------------------------------------------------
       Giro: sempre no mesmo sentido (o do giro automático). O
       mouse/toque só acelera ou desacelera esse giro — nunca
       inverte nem para. Depois que solta, a velocidade volta
       sozinha pro ritmo padrão.
       --------------------------------------------------------- */
    var BASE_SPEED = 0.008;   // sentido e ritmo do giro automático
    var MIN_SPEED = BASE_SPEED * 0.2; // nunca fica mais lento que isso (e nunca inverte)
    var spinExtra = 0;        // "empurrão" temporário vindo do arraste
    var isDragging = false;
    var lastX = 0;
    var canvasEl = renderer.domElement;

    function pointerDown(e) {
      isDragging = true;
      lastX = (e.touches ? e.touches[0].clientX : e.clientX);
    }
    function pointerMove(e) {
      if (!isDragging) return;
      var x = (e.touches ? e.touches[0].clientX : e.clientX);
      var dx = x - lastX;
      lastX = x;
      /* arrastar pra qualquer lado só some ao giro que já existe —
         nunca deixa a velocidade final ficar abaixo do mínimo, isso
         é o que impede o giro de inverter ou travar */
      spinExtra += dx * 0.0006;
      var maxExtra = BASE_SPEED * 6;
      if (spinExtra > maxExtra) spinExtra = maxExtra;
      if (spinExtra < -BASE_SPEED + MIN_SPEED) spinExtra = -BASE_SPEED + MIN_SPEED;
    }
    function pointerUp() { isDragging = false; }

    canvasEl.addEventListener("pointerdown", pointerDown);
    window.addEventListener("pointermove", pointerMove);
    window.addEventListener("pointerup", pointerUp);
    canvasEl.addEventListener("touchstart", pointerDown, { passive: true });
    window.addEventListener("touchmove", pointerMove, { passive: true });
    window.addEventListener("touchend", pointerUp);

    var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function tick() {
      if (!reduceMotion && group) {
        /* o "empurrão" do arraste relaxa de volta pro ritmo padrão sozinho */
        if (!isDragging) spinExtra *= 0.94;
        var speed = BASE_SPEED + spinExtra;
        if (speed < MIN_SPEED) speed = MIN_SPEED; // trava de segurança: nunca inverte
        group.rotation.y += speed;
      }
      renderer.render(scene, camera);
      requestAnimationFrame(tick);
    }
    tick();
  }
})();
