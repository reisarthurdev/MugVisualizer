/* =========================================================
   Bug Mug — geometria 3D da caneca, compartilhada
   Usado tanto pelo preview do editor (editor.html/script.js)
   quanto pela caneca decorativa da home (index.html/home.js),
   pra ser exatamente o mesmo modelo nos dois lugares.
   ========================================================= */
window.BugMug3D = (function () {
  "use strict";

  /* opts:
       THREE       — referência à lib (obrigatório)
       bodyHeight  — altura do corpo (padrão 1.0)
       artAspect   — largura/altura da arte (padrão = proporção do canvas do editor, 2000x900)
       gapDeg      — faixa em branco atrás da alça, em graus (padrão 65)
       texture     — THREE.Texture já pronta pra arte (opcional)
       bodyColor   — cor sólida usada quando não há texture (padrão vermelho da marca)
     Retorna { group, artMaterial, bodyRadius, bodyHeight } — artMaterial.map
     pode ser trocado depois (ex: artMaterial.map = novaTexture; artMaterial.needsUpdate = true). */
  function buildMug(opts) {
    opts = opts || {};
    var THREE = opts.THREE || window.THREE;
    var bodyHeight = opts.bodyHeight || 1.0;
    var artAspect = opts.artAspect || (2000 / 900);
    var gapDeg = opts.gapDeg != null ? opts.gapDeg : 65;

    var ART_DEG = 360 - gapDeg;
    var artThetaLength = ART_DEG * Math.PI / 180;
    var gapThetaLength = gapDeg * Math.PI / 180;
    var bodyRadius = bodyHeight * artAspect / artThetaLength;

    var handleTheta = Math.PI / 2;
    var gapThetaStart = handleTheta - gapThetaLength / 2;
    var artThetaStart = gapThetaStart + gapThetaLength;

    var group = new THREE.Group();

    var artMat = new THREE.MeshStandardMaterial({
      map: opts.texture || null,
      color: opts.texture ? 0xffffff : (opts.bodyColor != null ? opts.bodyColor : 0xe1131f),
      roughness: 0.35,
      metalness: 0.03
    });
    var artGeom = new THREE.CylinderGeometry(
      bodyRadius, bodyRadius, bodyHeight, 80, 1, true, artThetaStart, artThetaLength
    );
    var artBody = new THREE.Mesh(artGeom, artMat);
    artBody.castShadow = true;
    artBody.receiveShadow = true;
    group.add(artBody);

    var ceramicMat = new THREE.MeshStandardMaterial({ color: 0xfafafa, roughness: 0.3, metalness: 0.02 });

    var gapGeom = new THREE.CylinderGeometry(
      bodyRadius, bodyRadius, bodyHeight, 24, 1, true, gapThetaStart, gapThetaLength
    );
    var gapBody = new THREE.Mesh(gapGeom, ceramicMat);
    gapBody.castShadow = true;
    gapBody.receiveShadow = true;
    group.add(gapBody);

    var bottomGeom = new THREE.CircleGeometry(bodyRadius, 80);
    var bottom = new THREE.Mesh(bottomGeom, ceramicMat);
    bottom.rotation.x = -Math.PI / 2;
    bottom.position.y = -bodyHeight / 2;
    bottom.receiveShadow = true;
    group.add(bottom);

    var innerGeom = new THREE.CircleGeometry(bodyRadius * 0.97, 80);
    var innerMat = new THREE.MeshStandardMaterial({ color: 0x4a4a4a, roughness: 0.7 });
    var inner = new THREE.Mesh(innerGeom, innerMat);
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = bodyHeight / 2 - 0.012;
    group.add(inner);

    var aY = bodyHeight * 0.34;
    var aX = aY * 0.95;
    var cx = bodyRadius;
    var tubeR = bodyRadius * 0.14;
    var handlePoints = [];
    var N = 60;
    for (var k = 0; k <= N; k++) {
      var t = k / N;
      var angle = Math.PI / 2 - t * Math.PI;
      handlePoints.push(new THREE.Vector3(
        cx + aX * Math.cos(angle),
        aY * Math.sin(angle),
        0
      ));
    }
    var handleCurve = new THREE.CatmullRomCurve3(handlePoints, false, "catmullrom", 0);
    var handleGeom = new THREE.TubeGeometry(handleCurve, 64, tubeR, 16, false);
    var handle = new THREE.Mesh(handleGeom, ceramicMat);
    handle.castShadow = true;
    handle.receiveShadow = true;
    group.add(handle);

    return { group: group, artMaterial: artMat, bodyRadius: bodyRadius, bodyHeight: bodyHeight };
  }

  function makeSoftShadowTexture(THREE) {
    THREE = THREE || window.THREE;
    var c = document.createElement("canvas");
    c.width = c.height = 256;
    var cctx = c.getContext("2d");
    var grad = cctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, "rgba(0,0,0,0.5)");
    grad.addColorStop(0.55, "rgba(0,0,0,0.22)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    cctx.fillStyle = grad;
    cctx.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
  }

  /* Chave de localStorage onde o editor guarda um snapshot leve
     (JPEG reduzido) da arte atual, pra caneca da home poder usar
     o mesmo desenho sem precisar dos dois lados abertos ao mesmo
     tempo — a home só lê na hora que a página carrega. */
  var STORAGE_KEY = "bugmug-design-v1";

  function loadSavedDesign() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  return {
    buildMug: buildMug,
    makeSoftShadowTexture: makeSoftShadowTexture,
    STORAGE_KEY: STORAGE_KEY,
    loadSavedDesign: loadSavedDesign
  };
})();
