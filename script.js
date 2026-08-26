/* =========================================================
   Bug Mug — Editor completo
   - Canvas de pintura (lápis/borracha/balde) por baixo
   - Camadas de imagem arrastáveis por cima (mover/girar/
     redimensionar/duplicar, igual Photoshop)
   - Undo/redo unificado
   - Caneca 3D real com Three.js, texturizada com o canvas
   ========================================================= */

(function () {
  "use strict";

  var ACCENT = "#e1131f";
  var HANDLE_HIT_R = 90;
  var HANDLE_DRAW_R = 26;
  var ROTATE_GAP = 90;

  /* Atalho pra tradução — funciona mesmo se o i18n.js ainda não
     tiver terminado de carregar (usa o texto em pt-BR como fallback). */
  function t(key, fallback) {
    return (window.I18N && window.I18N.t) ? window.I18N.t(key, fallback) : fallback;
  }

  /* Tema (sol/lua) fica em theme.js, compartilhado com a home. */

  /* ---------------------------------------------------------
     Abas
     --------------------------------------------------------- */
  var tabButtons = document.querySelectorAll(".tab-btn");
  var tabPanels = document.querySelectorAll(".tab-panel");
  tabButtons.forEach(function (btn) {
    btn.addEventListener("click", function () {
      var tabName = btn.getAttribute("data-tab");
      tabButtons.forEach(function (b) { b.classList.remove("is-active"); });
      tabPanels.forEach(function (p) { p.hidden = true; });
      btn.classList.add("is-active");
      var panel = document.getElementById("tab-" + tabName);
      if (panel) panel.hidden = false;
    });
  });

  /* ---------------------------------------------------------
     Canvas visível (composição final) + canvas de pintura
     (lápis/borracha/balde ficam aqui, por baixo das camadas)
     --------------------------------------------------------- */
  var canvas = document.getElementById("designCanvas");
  var ctx = canvas.getContext("2d", { willReadFrequently: true });
  var CW = canvas.width;
  var CH = canvas.height;

  var paintCanvas = document.createElement("canvas");
  paintCanvas.width = CW;
  paintCanvas.height = CH;
  var paintCtx = paintCanvas.getContext("2d", { willReadFrequently: true });
  paintCtx.fillStyle = "#ffffff";
  paintCtx.fillRect(0, 0, CW, CH);

  var SUPPORTS_CTX_FILTER = (function () {
    try { return "filter" in ctx; } catch (e) { return false; }
  })();

  /* ---------------------------------------------------------
     Camadas de imagem
     --------------------------------------------------------- */
  var layers = [];
  var selectedId = null;
  var nextLayerId = 1;
  var dragState = null;

  function getSelectedLayer() {
    for (var i = 0; i < layers.length; i++) {
      if (layers[i].id === selectedId) return layers[i];
    }
    return null;
  }

  function cloneLayerData(layer) {
    return {
      id: layer.id,
      img: layer.img,
      x: layer.x,
      y: layer.y,
      scale: layer.scale,
      rotation: layer.rotation,
      opacity: layer.opacity,
      brightness: layer.brightness,
      contrast: layer.contrast,
      saturation: layer.saturation,
      flipped: layer.flipped
    };
  }

  document.addEventListener("i18n:changed", function () {
    refreshLayerList();
  });

  /* ---------------------------------------------------------
     Persistência do desenho — guarda o estado (fundo pintado +
     camadas) no localStorage pra sobreviver a navegar da home
     pro editor e voltar (e a fechar/reabrir a aba). É debounced
     e usa imagens reduzidas/JPEG pra não pesar demais.
     --------------------------------------------------------- */
  var EDITOR_STORAGE_KEY = "bugmug-editor-state-v1";

  function serializeLayerForStorage(layer, maxW) {
    var iw = layer.img.naturalWidth || layer.img.width || 1;
    var ih = layer.img.naturalHeight || layer.img.height || 1;
    var scale = Math.min(1, maxW / Math.max(iw, ih));
    var w = Math.max(1, Math.round(iw * scale));
    var h = Math.max(1, Math.round(ih * scale));
    var tmp = document.createElement("canvas");
    tmp.width = w;
    tmp.height = h;
    tmp.getContext("2d").drawImage(layer.img, 0, 0, w, h);
    return {
      id: layer.id,
      x: layer.x,
      y: layer.y,
      scale: layer.scale,
      rotation: layer.rotation,
      opacity: layer.opacity,
      brightness: layer.brightness,
      contrast: layer.contrast,
      saturation: layer.saturation,
      flipped: layer.flipped,
      imgDataUrl: tmp.toDataURL("image/jpeg", 0.88)
    };
  }

  var editorSaveTimer = null;
  function scheduleEditorStateSave() {
    if (editorSaveTimer) clearTimeout(editorSaveTimer);
    editorSaveTimer = setTimeout(saveEditorState, 900);
  }
  function saveEditorState() {
    try {
      var paintTmp = document.createElement("canvas");
      paintTmp.width = CW;
      paintTmp.height = CH;
      paintTmp.getContext("2d").drawImage(paintCanvas, 0, 0);
      var payload = {
        paintData: paintTmp.toDataURL("image/jpeg", 0.92),
        layers: layers.map(function (l) { return serializeLayerForStorage(l, 1600); }),
        nextLayerId: nextLayerId,
        savedAt: Date.now()
      };
      localStorage.setItem(EDITOR_STORAGE_KEY, JSON.stringify(payload));
    } catch (e) { /* quota cheia ou storage bloqueado — ignora silenciosamente */ }
  }

  /* Retorna true se achou algo salvo (e disparou o carregamento
     assíncrono das imagens); false se não havia nada — nesse caso
     quem chamou segue com a tela em branco normalmente. */
  function restoreEditorState() {
    var raw;
    try { raw = localStorage.getItem(EDITOR_STORAGE_KEY); } catch (e) { return false; }
    if (!raw) return false;
    var state;
    try { state = JSON.parse(raw); } catch (e) { return false; }
    if (!state || !state.paintData) return false;

    var paintImg = new Image();
    paintImg.onload = function () {
      paintCtx.clearRect(0, 0, CW, CH);
      paintCtx.drawImage(paintImg, 0, 0, CW, CH);

      var entries = state.layers || [];
      var pending = entries.length;
      var restored = [];

      function finishRestore() {
        layers = restored.filter(Boolean);
        if (state.nextLayerId) nextLayerId = Math.max(nextLayerId, state.nextLayerId);
        selectedId = null;
        refreshAdjustPanel();
        refreshLayerList();
        render();
      }

      if (pending === 0) { finishRestore(); return; }
      entries.forEach(function (entry, idx) {
        var img = new Image();
        img.onload = function () {
          restored[idx] = {
            id: entry.id, img: img, x: entry.x, y: entry.y, scale: entry.scale,
            rotation: entry.rotation, opacity: entry.opacity, brightness: entry.brightness,
            contrast: entry.contrast, saturation: entry.saturation, flipped: entry.flipped
          };
          pending--;
          if (pending === 0) finishRestore();
        };
        img.onerror = function () {
          pending--;
          if (pending === 0) finishRestore();
        };
        img.src = entry.imgDataUrl;
      });
    };
    paintImg.onerror = function () { /* dado corrompido — segue com tela em branco */ };
    paintImg.src = state.paintData;
    return true;
  }

  /* ---------------------------------------------------------
     Ferramentas
     --------------------------------------------------------- */
  var toolState = {
    current: "move",
    color: "#000000",
    brushSize: 5,
    isDrawing: false
  };

  var colorPicker = document.getElementById("colorPicker");
  var brushSizeInput = document.getElementById("brushSize");
  var colorSwatch = document.querySelector(".color-swatch");

  colorPicker.addEventListener("input", function () {
    toolState.color = colorPicker.value;
    colorSwatch.style.background = toolState.color;
  });
  colorSwatch.style.background = toolState.color;

  brushSizeInput.addEventListener("input", function () {
    toolState.brushSize = Number(brushSizeInput.value);
  });

  var toolButtons = document.querySelectorAll(".tool-btn[data-tool]");
  function selectTool(name) {
    toolState.current = name;
    toolButtons.forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-tool") === name);
    });
    canvas.classList.remove("select-cursor", "move-cursor");
    if (name === "move") {
      canvas.classList.add("move-cursor");
      canvas.style.cursor = "";
    } else {
      canvas.style.cursor = "crosshair";
    }
    if (name !== "move") {
      selectedId = null;
      refreshAdjustPanel();
      refreshLayerList();
      render();
    }
  }
  toolButtons.forEach(function (btn) {
    btn.addEventListener("click", function () { selectTool(btn.getAttribute("data-tool")); });
  });
  selectTool("move");

  /* ---------------------------------------------------------
     Undo / Redo (cobre pintura e camadas juntos)
     --------------------------------------------------------- */
  var undoStack = [];
  var redoStack = [];
  var MAX_UNDO = 40;

  function snapshotState() {
    return {
      paintData: paintCanvas.toDataURL(),
      layers: layers.map(cloneLayerData)
    };
  }

  function applyState(state, done) {
    var img = new Image();
    img.onload = function () {
      paintCtx.clearRect(0, 0, CW, CH);
      paintCtx.drawImage(img, 0, 0);
      layers = state.layers.map(cloneLayerData);
      selectedId = null;
      refreshAdjustPanel();
      refreshLayerList();
      render();
      if (done) done();
    };
    img.src = state.paintData;
  }

  function saveState() {
    undoStack.push(snapshotState());
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    redoStack = [];
    updateUndoRedoButtons();
  }

  function undo() {
    if (undoStack.length === 0) return;
    redoStack.push(snapshotState());
    applyState(undoStack.pop());
    updateUndoRedoButtons();
  }

  function redo() {
    if (redoStack.length === 0) return;
    undoStack.push(snapshotState());
    applyState(redoStack.pop());
    updateUndoRedoButtons();
  }

  function updateUndoRedoButtons() {
    document.getElementById("btnUndo").disabled = undoStack.length === 0;
    document.getElementById("btnRedo").disabled = redoStack.length === 0;
  }

  document.getElementById("btnUndo").addEventListener("click", undo);
  document.getElementById("btnRedo").addEventListener("click", redo);

  document.getElementById("btnClear").addEventListener("click", function () {
    if (!confirm(t("confirm.clear_all", "Limpar tudo (desenho e camadas)?"))) return;
    saveState();
    paintCtx.clearRect(0, 0, CW, CH);
    paintCtx.fillStyle = "#ffffff";
    paintCtx.fillRect(0, 0, CW, CH);
    layers = [];
    selectedId = null;
    refreshAdjustPanel();
    refreshLayerList();
    render();
  });

  /* ---------------------------------------------------------
     Geometria das camadas (cantos + alças, em espaço do canvas)
     --------------------------------------------------------- */
  function getLayerGeometry(layer) {
    var w = layer.img.width * layer.scale;
    var h = layer.img.height * layer.scale;
    var hw = w / 2, hh = h / 2;
    var rad = layer.rotation * Math.PI / 180;
    var cos = Math.cos(rad), sin = Math.sin(rad);
    var flip = layer.flipped ? -1 : 1;

    function toCanvas(lx, ly) {
      var fx = lx * flip;
      return {
        x: layer.x + fx * cos - ly * sin,
        y: layer.y + fx * sin + ly * cos
      };
    }

    return {
      tl: toCanvas(-hw, -hh),
      tr: toCanvas(hw, -hh),
      br: toCanvas(hw, hh),
      bl: toCanvas(-hw, hh),
      rotateHandle: toCanvas(0, -hh - ROTATE_GAP)
    };
  }

  function pointInLayer(px, py, layer) {
    var dx = px - layer.x, dy = py - layer.y;
    var rad = -layer.rotation * Math.PI / 180;
    var cos = Math.cos(rad), sin = Math.sin(rad);
    var lx = dx * cos - dy * sin;
    var ly = dx * sin + dy * cos;
    var hw = layer.img.width * layer.scale / 2;
    var hh = layer.img.height * layer.scale / 2;
    return Math.abs(lx) <= hw && Math.abs(ly) <= hh;
  }

  function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }

  function hitTest(px, py) {
    var selected = getSelectedLayer();
    if (selected) {
      var g = getLayerGeometry(selected);
      /* Quatro cantos — todos redimensionam (escala a partir do centro) */
      if (dist(px, py, g.tl.x, g.tl.y) <= HANDLE_HIT_R) return { type: "scale", layer: selected };
      if (dist(px, py, g.tr.x, g.tr.y) <= HANDLE_HIT_R) return { type: "scale", layer: selected };
      if (dist(px, py, g.br.x, g.br.y) <= HANDLE_HIT_R) return { type: "scale", layer: selected };
      if (dist(px, py, g.bl.x, g.bl.y) <= HANDLE_HIT_R) return { type: "scale", layer: selected };
      if (dist(px, py, g.rotateHandle.x, g.rotateHandle.y) <= HANDLE_HIT_R) return { type: "rotate", layer: selected };
      if (pointInLayer(px, py, selected)) return { type: "move", layer: selected };
    }
    for (var i = layers.length - 1; i >= 0; i--) {
      if (pointInLayer(px, py, layers[i])) return { type: "move", layer: layers[i] };
    }
    return null;
  }

  /* ---------------------------------------------------------
     Desenho da composição final
     --------------------------------------------------------- */
  function drawLayer(layer) {
    ctx.save();
    ctx.globalAlpha = layer.opacity / 100;
    if (SUPPORTS_CTX_FILTER) {
      ctx.filter = "brightness(" + layer.brightness + "%) contrast(" + layer.contrast + "%) saturate(" + layer.saturation + "%)";
    }
    ctx.translate(layer.x, layer.y);
    ctx.rotate(layer.rotation * Math.PI / 180);
    ctx.scale(layer.flipped ? -layer.scale : layer.scale, layer.scale);
    ctx.drawImage(layer.img, -layer.img.width / 2, -layer.img.height / 2);
    ctx.restore();
  }

  /* Quadradinho branco com borda colorida — igual ao Photoshop */
  function drawCornerSquare(pt) {
    var s = 22; /* metade do lado do quadrado, em pixels do canvas */
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(pt.x - s, pt.y - s, s * 2, s * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = ACCENT;
    ctx.strokeRect(pt.x - s, pt.y - s, s * 2, s * 2);
  }

  function drawGizmo(layer) {
    var g = getLayerGeometry(layer);
    ctx.save();

    /* Borda tracejada */
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 4;
    ctx.setLineDash([16, 12]);
    ctx.beginPath();
    ctx.moveTo(g.tl.x, g.tl.y);
    ctx.lineTo(g.tr.x, g.tr.y);
    ctx.lineTo(g.br.x, g.br.y);
    ctx.lineTo(g.bl.x, g.bl.y);
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);

    /* Linha até a alça de rotação */
    var topMid = { x: (g.tl.x + g.tr.x) / 2, y: (g.tl.y + g.tr.y) / 2 };
    ctx.beginPath();
    ctx.moveTo(topMid.x, topMid.y);
    ctx.lineTo(g.rotateHandle.x, g.rotateHandle.y);
    ctx.stroke();

    /* Quatro quadradinhos de redimensionamento */
    drawCornerSquare(g.tl);
    drawCornerSquare(g.tr);
    drawCornerSquare(g.br);
    drawCornerSquare(g.bl);

    /* Alça de rotação — círculo com seta circular */
    drawHandleBase(g.rotateHandle);
    ctx.beginPath();
    ctx.arc(g.rotateHandle.x, g.rotateHandle.y, 11, 0.3 * Math.PI, 1.7 * Math.PI);
    ctx.stroke();
    var ang = 1.7 * Math.PI;
    var ax = g.rotateHandle.x + 11 * Math.cos(ang);
    var ay = g.rotateHandle.y + 11 * Math.sin(ang);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax - 7, ay - 3);
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax - 2, ay - 8);
    ctx.stroke();

    ctx.restore();
  }

  var mugUpdateScheduled = false;
  function scheduleMugUpdate() {
    if (mugUpdateScheduled) return;
    mugUpdateScheduled = true;
    requestAnimationFrame(function () {
      mugUpdateScheduled = false;
      if (mugTexture) mugTexture.needsUpdate = true;
    });
  }

  /* Salva um snapshot leve (JPEG reduzido) da arte atual no
     localStorage, pra caneca 3D da home usar o mesmo desenho.
     Debounced pra não gerar toDataURL a cada traço do pincel. */
  var designSaveTimer = null;
  function scheduleDesignSave() {
    if (designSaveTimer) clearTimeout(designSaveTimer);
    designSaveTimer = setTimeout(saveDesignSnapshot, 700);
  }
  function saveDesignSnapshot() {
    try {
      var maxW = 900;
      var scale = Math.min(1, maxW / CW);
      var w = Math.round(CW * scale);
      var h = Math.round(CH * scale);
      var tmp = document.createElement("canvas");
      tmp.width = w;
      tmp.height = h;
      tmp.getContext("2d").drawImage(canvas, 0, 0, w, h);
      var dataUrl = tmp.toDataURL("image/jpeg", 0.85);
      localStorage.setItem(window.BugMug3D.STORAGE_KEY, JSON.stringify({
        dataUrl: dataUrl, w: CW, h: CH, savedAt: Date.now()
      }));
    } catch (e) { /* quota cheia ou storage bloqueado — ignora */ }
  }

  function render() {
    ctx.clearRect(0, 0, CW, CH);
    ctx.drawImage(paintCanvas, 0, 0);
    for (var i = 0; i < layers.length; i++) drawLayer(layers[i]);
    var selected = getSelectedLayer();
    if (selected) drawGizmo(selected);
    scheduleMugUpdate();
    scheduleDesignSave();
    scheduleEditorStateSave();
  }

  /* ---------------------------------------------------------
     Coordenadas do ponteiro em espaço do canvas
     --------------------------------------------------------- */
  function getCanvasPos(evt) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: (evt.clientX - rect.left) * (CW / rect.width),
      y: (evt.clientY - rect.top) * (CH / rect.height)
    };
  }

  /* ---------------------------------------------------------
     Pintura: lápis / borracha / balde
     --------------------------------------------------------- */
  var lastPencilX = 0, lastPencilY = 0;

  function drawPencilDot(x, y) {
    paintCtx.beginPath();
    paintCtx.arc(x, y, toolState.brushSize / 2, 0, Math.PI * 2);
    paintCtx.fillStyle = toolState.color;
    paintCtx.fill();
  }
  function drawPencilSegment(fromX, fromY, toX, toY) {
    /* path novo a cada segmento — se reusarmos o mesmo path, o
       stroke() re-desenha tudo desde o início a cada movimento,
       e o ponto inicial acaba ficando mais grosso/escuro */
    paintCtx.lineWidth = toolState.brushSize;
    paintCtx.lineCap = "round";
    paintCtx.lineJoin = "round";
    paintCtx.strokeStyle = toolState.color;
    paintCtx.beginPath();
    paintCtx.moveTo(fromX, fromY);
    paintCtx.lineTo(toX, toY);
    paintCtx.stroke();
  }
  function eraseAt(x, y) {
    paintCtx.save();
    paintCtx.beginPath();
    paintCtx.arc(x, y, toolState.brushSize / 2, 0, Math.PI * 2);
    paintCtx.clip();
    paintCtx.fillStyle = "#ffffff";
    paintCtx.fillRect(x - toolState.brushSize, y - toolState.brushSize, toolState.brushSize * 2, toolState.brushSize * 2);
    paintCtx.restore();
  }

  function floodFill(x, y) {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || x >= CW || y < 0 || y >= CH) return;

    var imageData = paintCtx.getImageData(0, 0, CW, CH);
    var data = imageData.data;
    var idx = (y * CW + x) * 4;
    var targetR = data[idx], targetG = data[idx + 1], targetB = data[idx + 2], targetA = data[idx + 3];

    var fillR = parseInt(toolState.color.substr(1, 2), 16);
    var fillG = parseInt(toolState.color.substr(3, 2), 16);
    var fillB = parseInt(toolState.color.substr(5, 2), 16);

    if (targetR === fillR && targetG === fillG && targetB === fillB && targetA === 255) return;

    var stack = [[x, y]];
    var visited = new Uint8Array(CW * CH);

    while (stack.length > 0) {
      var p = stack.pop();
      var px = p[0], py = p[1];
      if (px < 0 || px >= CW || py < 0 || py >= CH) continue;
      if (visited[py * CW + px]) continue;
      var pIdx = (py * CW + px) * 4;
      if (data[pIdx] === targetR && data[pIdx + 1] === targetG && data[pIdx + 2] === targetB && data[pIdx + 3] === targetA) {
        visited[py * CW + px] = 1;
        data[pIdx] = fillR; data[pIdx + 1] = fillG; data[pIdx + 2] = fillB; data[pIdx + 3] = 255;
        stack.push([px - 1, py]); stack.push([px + 1, py]);
        stack.push([px, py - 1]); stack.push([px, py + 1]);
      }
    }
    paintCtx.putImageData(imageData, 0, 0);
  }

  /* ---------------------------------------------------------
     Eventos do canvas — ramifica por ferramenta ativa
     --------------------------------------------------------- */
  canvas.addEventListener("pointerdown", function (e) {
    var p = getCanvasPos(e);

    if (toolState.current === "pencil") {
      saveState();
      canvas.setPointerCapture(e.pointerId);
      toolState.isDrawing = true;
      lastPencilX = p.x;
      lastPencilY = p.y;
      drawPencilDot(p.x, p.y);
      render();
      return;
    }
    if (toolState.current === "eraser") {
      saveState();
      canvas.setPointerCapture(e.pointerId);
      toolState.isDrawing = true;
      eraseAt(p.x, p.y);
      render();
      return;
    }
    if (toolState.current === "bucket") {
      saveState();
      floodFill(p.x, p.y);
      render();
      return;
    }

    /* ferramenta Mover */
    var hit = hitTest(p.x, p.y);
    if (!hit) {
      selectedId = null;
      refreshAdjustPanel();
      refreshLayerList();
      render();
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add("is-dragging");

    var targetLayer = hit.layer;
    if (e.altKey && hit.type === "move") {
      saveState();
      var copy = cloneLayerData(targetLayer);
      copy.id = "L" + (nextLayerId++);
      layers.push(copy);
      targetLayer = copy;
    } else {
      saveState();
    }
    selectedId = targetLayer.id;
    refreshAdjustPanel();
    refreshLayerList();

    if (hit.type === "move") {
      dragState = { type: "move", layer: targetLayer, lastX: p.x, lastY: p.y };
    } else if (hit.type === "scale") {
      var dx0 = p.x - targetLayer.x, dy0 = p.y - targetLayer.y;
      dragState = { type: "scale", layer: targetLayer, startDist: Math.max(Math.hypot(dx0, dy0), 1), startScale: targetLayer.scale };
    } else if (hit.type === "rotate") {
      dragState = { type: "rotate", layer: targetLayer, startAngle: Math.atan2(p.y - targetLayer.y, p.x - targetLayer.x), startRotation: targetLayer.rotation };
    }
    render();
  });

  canvas.addEventListener("pointermove", function (e) {
    var p = getCanvasPos(e);

    if (toolState.isDrawing && toolState.current === "pencil") {
      drawPencilSegment(lastPencilX, lastPencilY, p.x, p.y);
      lastPencilX = p.x;
      lastPencilY = p.y;
      render();
      return;
    }
    if (toolState.isDrawing && toolState.current === "eraser") { eraseAt(p.x, p.y); render(); return; }

    if (!dragState) return;
    var layer = dragState.layer;
    if (dragState.type === "move") {
      layer.x += (p.x - dragState.lastX);
      layer.y += (p.y - dragState.lastY);
      dragState.lastX = p.x;
      dragState.lastY = p.y;
    } else if (dragState.type === "scale") {
      var d = Math.hypot(p.x - layer.x, p.y - layer.y);
      layer.scale = Math.min(Math.max(dragState.startScale * (d / dragState.startDist), 0.05), 8);
    } else if (dragState.type === "rotate") {
      var angle = Math.atan2(p.y - layer.y, p.x - layer.x);
      layer.rotation = dragState.startRotation + (angle - dragState.startAngle) * 180 / Math.PI;
    }
    render();
  });

  function endCanvasInteraction() {
    toolState.isDrawing = false;
    dragState = null;
    canvas.classList.remove("is-dragging");
  }
  canvas.addEventListener("pointerup", endCanvasInteraction);
  canvas.addEventListener("pointercancel", endCanvasInteraction);
  canvas.addEventListener("pointerleave", function () { if (toolState.current !== "move") endCanvasInteraction(); });

  /* ---------------------------------------------------------
     Camadas: adicionar / duplicar / mover na lista / excluir
     --------------------------------------------------------- */
  function addLayer(img) {
    var scale = Math.min((CW * 0.5) / img.width, (CH * 0.5) / img.height, 4);
    if (!isFinite(scale) || scale <= 0) scale = 1;
    var layer = {
      id: "L" + (nextLayerId++),
      img: img,
      x: CW / 2,
      y: CH / 2,
      scale: scale,
      rotation: 0,
      opacity: 100,
      brightness: 100,
      contrast: 100,
      saturation: 100,
      flipped: false
    };
    layers.push(layer);
    selectedId = layer.id;
    refreshLayerList();
    refreshAdjustPanel();
    render();
  }

  function addImageFromUrl(url) {
    saveState();
    var img = new Image();
    img.onload = function () { addLayer(img); };
    img.onerror = function () { console.warn("Não foi possível carregar:", url); };
    img.src = url;
  }

  function moveLayerInList(index, dir) {
    var newIndex = index + dir;
    if (newIndex < 0 || newIndex >= layers.length) return;
    saveState();
    var tmp = layers[index];
    layers[index] = layers[newIndex];
    layers[newIndex] = tmp;
    refreshLayerList();
    render();
  }

  function deleteLayer(id) {
    var idx = -1;
    for (var i = 0; i < layers.length; i++) { if (layers[i].id === id) { idx = i; break; } }
    if (idx < 0) return;
    saveState();
    layers.splice(idx, 1);
    if (selectedId === id) selectedId = null;
    refreshLayerList();
    refreshAdjustPanel();
    render();
  }

  function duplicateSelected() {
    var layer = getSelectedLayer();
    if (!layer) return;
    saveState();
    var copy = cloneLayerData(layer);
    copy.id = "L" + (nextLayerId++);
    copy.x += 50;
    copy.y += 50;
    layers.push(copy);
    selectedId = copy.id;
    refreshLayerList();
    refreshAdjustPanel();
    render();
  }

  /* ---------------------------------------------------------
     Lista de camadas (UI)
     --------------------------------------------------------- */
  var layerListEl = document.getElementById("layerList");

  function makeIconButton(label, aria) {
    var b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.setAttribute("aria-label", aria);
    b.title = aria;
    return b;
  }

  var TRASH_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" width="13" height="13">' +
    '<path d="M3 6h18"></path>' +
    '<path d="M19 6l-1.2 14.1a2 2 0 0 1-2 1.9H8.2a2 2 0 0 1-2-1.9L5 6"></path>' +
    '<path d="M9.5 6V4.5a1.5 1.5 0 0 1 1.5-1.5h2a1.5 1.5 0 0 1 1.5 1.5V6"></path>' +
    '<path d="M10 11v6"></path><path d="M14 11v6"></path></svg>';

  function makeTrashButton(aria) {
    var b = document.createElement("button");
    b.type = "button";
    b.innerHTML = TRASH_SVG;
    b.setAttribute("aria-label", aria);
    b.title = aria;
    return b;
  }

  function refreshLayerList() {
    layerListEl.innerHTML = "";

    for (var i = layers.length - 1; i >= 0; i--) {
      var layer = layers[i];
      var li = document.createElement("li");
      li.className = "layer-row" + (layer.id === selectedId ? " is-selected" : "");

      var thumb = document.createElement("img");
      thumb.className = "layer-thumb";
      thumb.src = layer.img.src;
      thumb.alt = "";

      var name = document.createElement("span");
      name.className = "layer-name";
      name.textContent = t("layer.name_prefix", "Camada") + " " + (i + 1);

      var actions = document.createElement("div");
      actions.className = "layer-actions";
      var upBtn = makeIconButton("\u25B2", t("layer.bring_front", "Trazer para frente"));
      var downBtn = makeIconButton("\u25BC", t("layer.send_back", "Enviar para trás"));
      var delBtn = makeTrashButton(t("layer.delete", "Excluir camada"));
      upBtn.disabled = (i === layers.length - 1);
      downBtn.disabled = (i === 0);

      (function (idx) {
        upBtn.addEventListener("click", function (e) { e.stopPropagation(); moveLayerInList(idx, 1); });
        downBtn.addEventListener("click", function (e) { e.stopPropagation(); moveLayerInList(idx, -1); });
      })(i);
      (function (id) {
        delBtn.addEventListener("click", function (e) { e.stopPropagation(); deleteLayer(id); });
      })(layer.id);

      actions.appendChild(upBtn);
      actions.appendChild(downBtn);
      actions.appendChild(delBtn);
      li.appendChild(thumb);
      li.appendChild(name);
      li.appendChild(actions);

      (function (id) {
        li.addEventListener("click", function () {
          selectTool("move");
          selectedId = id;
          refreshLayerList();
          refreshAdjustPanel();
          render();
        });
      })(layer.id);

      layerListEl.appendChild(li);
    }

    /* Camada de fundo — representa o branco/pintura por baixo de tudo.
       Não se move/gira/redimensiona, mas aparece pra deixar claro que
       ela existe (igual o "Background" do Photoshop). */
    var bgLi = document.createElement("li");
    bgLi.className = "layer-row layer-row-bg" + (selectedId === null ? " is-selected" : "");
    bgLi.title = t("layer.background_lock_title", "Fixa — não move, gira nem redimensiona");
    var bgThumb = document.createElement("span");
    bgThumb.className = "layer-thumb layer-thumb-bg";
    var bgName = document.createElement("span");
    bgName.className = "layer-name";
    bgName.textContent = t("layer.background", "Plano de fundo");
    bgLi.appendChild(bgThumb);
    bgLi.appendChild(bgName);
    bgLi.addEventListener("click", function () {
      selectedId = null;
      refreshLayerList();
      refreshAdjustPanel();
      render();
    });
    layerListEl.appendChild(bgLi);
  }

  /* ---------------------------------------------------------
     Painel de ajustes
     --------------------------------------------------------- */
  var adjustBlock = document.getElementById("adjustBlock");
  var rangeOpacity = document.getElementById("rangeOpacity");
  var rangeBrightness = document.getElementById("rangeBrightness");
  var rangeContrast = document.getElementById("rangeContrast");
  var rangeSaturation = document.getElementById("rangeSaturation");

  function refreshAdjustPanel() {
    var layer = getSelectedLayer();
    adjustBlock.hidden = !layer;
    if (!layer) return;
    rangeOpacity.value = layer.opacity;
    rangeBrightness.value = layer.brightness;
    rangeContrast.value = layer.contrast;
    rangeSaturation.value = layer.saturation;
  }

  function bindRange(input, prop) {
    var pendingSave = true;
    input.addEventListener("pointerdown", function () { pendingSave = true; });
    input.addEventListener("input", function () {
      var layer = getSelectedLayer();
      if (!layer) return;
      if (pendingSave) { saveState(); pendingSave = false; }
      layer[prop] = Number(input.value);
      render();
    });
  }
  bindRange(rangeOpacity, "opacity");
  bindRange(rangeBrightness, "brightness");
  bindRange(rangeContrast, "contrast");
  bindRange(rangeSaturation, "saturation");

  document.getElementById("btnFlip").addEventListener("click", function () {
    var layer = getSelectedLayer();
    if (!layer) return;
    saveState();
    layer.flipped = !layer.flipped;
    render();
  });
  document.getElementById("btnDuplicate").addEventListener("click", duplicateSelected);
  document.getElementById("btnDelete").addEventListener("click", function () {
    if (selectedId) deleteLayer(selectedId);
  });

  /* ---------------------------------------------------------
     Exportação 2D — PNG / JPG / PSD (com camadas)
     --------------------------------------------------------- */
  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function withDeselected(fn) {
    var wasSelected = selectedId;
    selectedId = null;
    render();
    fn();
    selectedId = wasSelected;
    render();
  }

  function exportPNG() {
    withDeselected(function () {
      canvas.toBlob(function (blob) {
        if (blob) downloadBlob(blob, "arte-caneca.png");
      }, "image/png");
    });
  }

  function exportJPG() {
    withDeselected(function () {
      canvas.toBlob(function (blob) {
        if (blob) downloadBlob(blob, "arte-caneca.jpg");
      }, "image/jpeg", 0.92);
    });
  }

  function exportPSD() {
    withDeselected(function () {
      try {
        var bytes = buildPSD();
        var blob = new Blob([bytes], { type: "application/octet-stream" });
        downloadBlob(blob, "arte-caneca.psd");
      } catch (err) {
        console.error("Erro ao gerar PSD:", err);
        alert(t("psd.export_error", "Não foi possível gerar o PSD. Veja o console para detalhes."));
      }
    });
  }

  /* ----- Codificador PSD (binário, com camadas reais) ----- */
  function ByteWriter() { this.chunks = []; this.length = 0; }
  ByteWriter.prototype.writeBytes = function (arr) { this.chunks.push(arr); this.length += arr.length; };
  ByteWriter.prototype.writeUint8 = function (v) { this.writeBytes(new Uint8Array([v & 0xff])); };
  ByteWriter.prototype.writeUint16 = function (v) { this.writeBytes(new Uint8Array([(v >> 8) & 0xff, v & 0xff])); };
  ByteWriter.prototype.writeInt16 = function (v) { this.writeUint16(v < 0 ? v + 0x10000 : v); };
  ByteWriter.prototype.writeUint32 = function (v) {
    this.writeBytes(new Uint8Array([(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff]));
  };
  ByteWriter.prototype.writeInt32 = function (v) { this.writeUint32(v < 0 ? v + 0x100000000 : v); };
  ByteWriter.prototype.writeString = function (str) {
    var arr = new Uint8Array(str.length);
    for (var i = 0; i < str.length; i++) arr[i] = str.charCodeAt(i) & 0xff;
    this.writeBytes(arr);
  };
  ByteWriter.prototype.writePascalString = function (str, padMultiple) {
    var start = this.length;
    this.writeUint8(str.length);
    this.writeString(str);
    var total = this.length - start;
    var pad = (padMultiple - (total % padMultiple)) % padMultiple;
    for (var i = 0; i < pad; i++) this.writeUint8(0);
  };
  ByteWriter.prototype.toUint8Array = function () {
    var out = new Uint8Array(this.length);
    var offset = 0;
    for (var i = 0; i < this.chunks.length; i++) { out.set(this.chunks[i], offset); offset += this.chunks[i].length; }
    return out;
  };

  function planeFromRGBA(rgba, W, H, channelIndex) {
    var plane = new Uint8Array(W * H);
    for (var p = 0; p < W * H; p++) plane[p] = rgba[p * 4 + channelIndex];
    return plane;
  }

  /* Monta a lista de "camadas PSD": fundo (paintCanvas) + cada
     camada de imagem renderizada isoladamente (com filtros e flip
     já aplicados, mas SEM a opacidade — ela vai no campo Opacity
     da própria camada do PSD, pra continuar editável no Photoshop). */
  function collectPSDLayers() {
    var psdLayers = [];
    var bg = paintCtx.getImageData(0, 0, CW, CH).data;
    psdLayers.push({ name: t("layer.background", "Plano de fundo"), rgba: bg, opacity255: 255 });

    var off = document.createElement("canvas");
    off.width = CW;
    off.height = CH;
    var offCtx = off.getContext("2d");

    for (var i = 0; i < layers.length; i++) {
      var layer = layers[i];
      offCtx.clearRect(0, 0, CW, CH);
      offCtx.save();
      if (SUPPORTS_CTX_FILTER) {
        offCtx.filter = "brightness(" + layer.brightness + "%) contrast(" + layer.contrast + "%) saturate(" + layer.saturation + "%)";
      }
      offCtx.translate(layer.x, layer.y);
      offCtx.rotate(layer.rotation * Math.PI / 180);
      offCtx.scale(layer.flipped ? -layer.scale : layer.scale, layer.scale);
      offCtx.drawImage(layer.img, -layer.img.width / 2, -layer.img.height / 2);
      offCtx.restore();
      var data = offCtx.getImageData(0, 0, CW, CH).data;
      psdLayers.push({
        name: t("layer.name_prefix", "Camada") + " " + (i + 1),
        rgba: data,
        opacity255: Math.round(layer.opacity / 100 * 255)
      });
    }
    return psdLayers;
  }

  function encodePSD(W, H, psdLayers, mergedRGBA) {
    var header = new ByteWriter();
    header.writeString("8BPS");
    header.writeUint16(1);
    header.writeBytes(new Uint8Array(6));
    header.writeUint16(3);
    header.writeUint32(H);
    header.writeUint32(W);
    header.writeUint16(8);
    header.writeUint16(3);

    var colorModeData = new ByteWriter();
    colorModeData.writeUint32(0);

    var imageResources = new ByteWriter();
    imageResources.writeUint32(0);

    var layerCount = psdLayers.length;
    var recordsWriter = new ByteWriter();
    var channelDataWriter = new ByteWriter();

    for (var li = 0; li < layerCount; li++) {
      var L = psdLayers[li];
      recordsWriter.writeInt32(0);
      recordsWriter.writeInt32(0);
      recordsWriter.writeInt32(H);
      recordsWriter.writeInt32(W);
      recordsWriter.writeUint16(4);

      var channelIds = [0, 1, 2, -1];
      var channelPlanes = [];
      for (var c = 0; c < 4; c++) {
        var plane = planeFromRGBA(L.rgba, W, H, c);
        channelPlanes.push(plane);
        recordsWriter.writeInt16(channelIds[c]);
        recordsWriter.writeUint32(2 + plane.length);
      }

      recordsWriter.writeString("8BIM");
      recordsWriter.writeString("norm");
      recordsWriter.writeUint8(L.opacity255);
      recordsWriter.writeUint8(0);
      recordsWriter.writeUint8(0);
      recordsWriter.writeUint8(0);

      var extra = new ByteWriter();
      extra.writeUint32(0);
      extra.writeUint32(0);
      extra.writePascalString(L.name, 4);
      var extraBytes = extra.toUint8Array();
      recordsWriter.writeUint32(extraBytes.length);
      recordsWriter.writeBytes(extraBytes);

      for (var c2 = 0; c2 < 4; c2++) {
        channelDataWriter.writeUint16(0);
        channelDataWriter.writeBytes(channelPlanes[c2]);
      }
    }

    var layerInfoInner = new ByteWriter();
    layerInfoInner.writeUint16(layerCount);
    layerInfoInner.writeBytes(recordsWriter.toUint8Array());
    layerInfoInner.writeBytes(channelDataWriter.toUint8Array());
    var layerInfoInnerBytes = layerInfoInner.toUint8Array();
    var layerInfoPad = layerInfoInnerBytes.length % 2;

    var layerInfo = new ByteWriter();
    layerInfo.writeUint32(layerInfoInnerBytes.length + layerInfoPad);
    layerInfo.writeBytes(layerInfoInnerBytes);
    if (layerInfoPad) layerInfo.writeUint8(0);

    var layerAndMaskInner = new ByteWriter();
    layerAndMaskInner.writeBytes(layerInfo.toUint8Array());
    layerAndMaskInner.writeUint32(0);
    var layerAndMaskInnerBytes = layerAndMaskInner.toUint8Array();

    var layerAndMask = new ByteWriter();
    layerAndMask.writeUint32(layerAndMaskInnerBytes.length);
    layerAndMask.writeBytes(layerAndMaskInnerBytes);

    var compositeWriter = new ByteWriter();
    compositeWriter.writeUint16(0);
    for (var ch = 0; ch < 3; ch++) {
      compositeWriter.writeBytes(planeFromRGBA(mergedRGBA, W, H, ch));
    }

    var final = new ByteWriter();
    final.writeBytes(header.toUint8Array());
    final.writeBytes(colorModeData.toUint8Array());
    final.writeBytes(imageResources.toUint8Array());
    final.writeBytes(layerAndMask.toUint8Array());
    final.writeBytes(compositeWriter.toUint8Array());
    return final.toUint8Array();
  }

  function buildPSD() {
    var psdLayers = collectPSDLayers();
    var mergedRGBA = ctx.getImageData(0, 0, CW, CH).data;
    return encodePSD(CW, CH, psdLayers, mergedRGBA);
  }

  /* ----- Menus dropdown (genérico) ----- */
  function closeAllDropdowns() {
    document.querySelectorAll(".dropdown-list").forEach(function (d) { d.hidden = true; });
    document.querySelectorAll("[aria-expanded]").forEach(function (b) { b.setAttribute("aria-expanded", "false"); });
  }
  function setupDropdown(triggerBtn, listEl) {
    triggerBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      var willOpen = listEl.hidden;
      closeAllDropdowns();
      if (willOpen) {
        listEl.hidden = false;
        triggerBtn.setAttribute("aria-expanded", "true");
      }
    });
    listEl.addEventListener("click", function (e) { e.stopPropagation(); });
  }
  document.addEventListener("click", closeAllDropdowns);

  var exportDropdown2D = document.getElementById("exportDropdown2D");
  setupDropdown(document.getElementById("btnDownload"), exportDropdown2D);
  exportDropdown2D.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-export]");
    if (!btn) return;
    closeAllDropdowns();
    var format = btn.getAttribute("data-export");
    if (format === "png") exportPNG();
    else if (format === "jpg") exportJPG();
    else if (format === "psd") exportPSD();
  });

  /* ---------------------------------------------------------
     Atalhos de teclado (padrão Photoshop)
     --------------------------------------------------------- */
  document.addEventListener("keydown", function (e) {
    var active = document.activeElement;
    var isField = active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA");

    if (e.ctrlKey || e.metaKey) {
      if (e.key === "z" || e.key === "Z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if (e.key === "y" || e.key === "Y") { e.preventDefault(); redo(); }
      else if (e.key === "s" || e.key === "S") { e.preventDefault(); exportPNG(); }
      else if (e.key === "j" || e.key === "J") { e.preventDefault(); duplicateSelected(); }
      return;
    }
    if (isField) return;

    if (e.key === "p" || e.key === "P") selectTool("pencil");
    else if (e.key === "e" || e.key === "E") selectTool("eraser");
    else if (e.key === "b" || e.key === "B") selectTool("bucket");
    else if (e.key === "v" || e.key === "V") selectTool("move");
    else if ((e.key === "Delete" || e.key === "Backspace") && selectedId) { e.preventDefault(); deleteLayer(selectedId); }
  });

  /* ---------------------------------------------------------
     Amostras
     --------------------------------------------------------- */
  function loadSamples() {
    var gallery = document.getElementById("sampleGallery");
    fetch("assets/samples/manifest.json", { cache: "no-store" })
      .then(function (res) { if (!res.ok) throw new Error("manifest ausente"); return res.json(); })
      .then(function (files) {
        gallery.innerHTML = "";
        files.forEach(function (name) {
          var btn = document.createElement("button");
          btn.type = "button";
          btn.setAttribute("aria-label", t("sample.add_aria", "Adicionar amostra") + " " + name);
          var img = document.createElement("img");
          img.src = "assets/samples/" + name;
          img.loading = "lazy";
          btn.appendChild(img);
          btn.addEventListener("click", function () { addImageFromUrl("assets/samples/" + name); });
          gallery.appendChild(btn);
        });
      })
      .catch(function () {
        gallery.innerHTML = '<p class="muted small">Nenhuma amostra encontrada.</p>';
      });
  }

  /* ---------------------------------------------------------
     Upload (clique ou arrastar e soltar)
     --------------------------------------------------------- */
  var fileInput = document.getElementById("fileInput");
  var dropZone = document.getElementById("dropZone");

  function handleFiles(fileList) {
    Array.prototype.forEach.call(fileList, function (file) {
      if (!file.type || file.type.indexOf("image/") !== 0) return;
      addImageFromUrl(URL.createObjectURL(file));
    });
  }
  fileInput.addEventListener("change", function (e) { handleFiles(e.target.files); fileInput.value = ""; });

  ["dragenter", "dragover"].forEach(function (evt) {
    dropZone.addEventListener(evt, function (e) { e.preventDefault(); dropZone.classList.add("is-dragover"); });
  });
  ["dragleave", "drop"].forEach(function (evt) {
    dropZone.addEventListener(evt, function (e) { e.preventDefault(); dropZone.classList.remove("is-dragover"); });
  });
  dropZone.addEventListener("drop", function (e) {
    if (e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files);
  });
  dropZone.addEventListener("keydown", function (e) {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); }
  });

  /* ---------------------------------------------------------
     Drag-and-drop global no canvas
     Aceita imagens arrastadas de qualquer lugar (explorador de
     arquivos, browser, etc.) e as adiciona como nova camada.
     --------------------------------------------------------- */
  var canvasContainer = canvas.parentElement;
  var canvasDropOverlay = document.getElementById("canvasDropOverlay");
  var dragCounter = 0; /* contador pra ignorar dragenter/dragleave de filhos */

  function hasImageFiles(e) {
    if (!e.dataTransfer) return false;
    var types = e.dataTransfer.types;
    for (var i = 0; i < types.length; i++) {
      if (types[i] === "Files") return true;
    }
    return false;
  }

  document.addEventListener("dragenter", function (e) {
    if (!hasImageFiles(e)) return;
    e.preventDefault();
    dragCounter++;
    if (dragCounter === 1) {
      canvasContainer.classList.add("is-dragover");
      canvasDropOverlay.hidden = false;
    }
  });

  document.addEventListener("dragover", function (e) {
    if (!hasImageFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  });

  document.addEventListener("dragleave", function (e) {
    if (!hasImageFiles(e)) return;
    dragCounter--;
    if (dragCounter <= 0) {
      dragCounter = 0;
      canvasContainer.classList.remove("is-dragover");
      canvasDropOverlay.hidden = true;
    }
  });

  document.addEventListener("drop", function (e) {
    e.preventDefault();
    dragCounter = 0;
    canvasContainer.classList.remove("is-dragover");
    canvasDropOverlay.hidden = true;
    if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
    /* Só processa se for imagem — ignora drops de texto, links, etc. */
    handleFiles(e.dataTransfer.files);
    /* Muda pra aba Camadas pra o usuário ver a nova camada aparecer */
    var layersBtn = document.querySelector(".tab-btn[data-tab='layers']");
    if (layersBtn && !layersBtn.classList.contains("is-active")) layersBtn.click();
    /* Garante ferramenta Mover ativa pra poder ajustar o elemento recém-adicionado */
    selectTool("move");
  });

  /* ===========================================================
     VISUALIZADOR 3D — Three.js
     A proporção do cilindro é derivada da proporção real do
     canvas (CW/CH = 20/9), pra envolver a arte sem distorcer.
     =========================================================== */
  var viewer3DContainer = document.getElementById("viewer3DContainer");
  var mugScene, mugCamera, mugRenderer, mugGroup, mugTexture;
  var mugRotY = 0;
  var isDragging3D = false;
  var isExportingGIF = false;
  var lastX3D = 0;

  function init3D() {
    mugScene = new THREE.Scene();
    /* fundo transparente — deixa o CSS de .viewer aparecer atrás,
       então acompanha o tema (claro/escuro) igual ao resto da página */
    mugScene.background = null;

    var w = viewer3DContainer.clientWidth || 560;
    var h = viewer3DContainer.clientHeight || 420;

    mugCamera = new THREE.PerspectiveCamera(32, w / h, 0.1, 100);
    mugCamera.position.set(0, 0.05, 3.1);
    mugCamera.lookAt(0, 0, 0);

    mugRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    mugRenderer.setSize(w, h);
    mugRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    mugRenderer.shadowMap.enabled = true;
    mugRenderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mugRenderer.domElement.style.touchAction = "none";
    viewer3DContainer.appendChild(mugRenderer.domElement);

    var keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
    keyLight.position.set(2.4, 3.2, 3.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 10;
    keyLight.shadow.camera.left = -2;
    keyLight.shadow.camera.right = 2;
    keyLight.shadow.camera.top = 2;
    keyLight.shadow.camera.bottom = -2;
    keyLight.shadow.bias = -0.0015;
    mugScene.add(keyLight);

    var fillLight = new THREE.DirectionalLight(0xffffff, 0.4);
    fillLight.position.set(-4, 1, -2);
    mugScene.add(fillLight);

    var hemi = new THREE.HemisphereLight(0xffffff, 0x2b2f33, 0.55);
    mugScene.add(hemi);

    buildMug();

    /* sombra projetada (dinâmica, vem da luz principal) */
    var mugBottomY = -0.5; // = -bodyHeight/2, ver buildMug()
    var groundGeom = new THREE.PlaneGeometry(8, 8);
    var groundMat = new THREE.ShadowMaterial({ opacity: 0.4 });
    var ground = new THREE.Mesh(groundGeom, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = mugBottomY - 0.002;
    ground.receiveShadow = true;
    mugScene.add(ground);

    /* sombra de contato — mancha suave bem coladinha na base,
       reforça o "peso" da caneca sem depender só do shadow map */
    var contactTex = makeSoftShadowTexture();
    var contactGeom = new THREE.PlaneGeometry(1.7, 1.7);
    var contactMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false
    });
    var contact = new THREE.Mesh(contactGeom, contactMat);
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = mugBottomY - 0.001;
    mugScene.add(contact);

    var dom = mugRenderer.domElement;
    dom.addEventListener("pointerdown", function (e) { isDragging3D = true; lastX3D = e.clientX; dom.setPointerCapture(e.pointerId); });
    dom.addEventListener("pointermove", function (e) {
      if (!isDragging3D) return;
      mugRotY += (e.clientX - lastX3D) * 0.01;
      lastX3D = e.clientX;
    });
    dom.addEventListener("pointerup", function () { isDragging3D = false; });
    dom.addEventListener("pointercancel", function () { isDragging3D = false; });

    window.addEventListener("resize", resize3D);
    animate3D();
  }

  function makeSoftShadowTexture() {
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

  function resize3D() {
    var w = viewer3DContainer.clientWidth;
    var h = viewer3DContainer.clientHeight;
    if (!w || !h) return;
    mugCamera.aspect = w / h;
    mugCamera.updateProjectionMatrix();
    mugRenderer.setSize(w, h);
  }

  function buildMug() {
    var built = window.BugMug3D.buildMug({
      THREE: THREE,
      bodyHeight: 1.0,
      artAspect: CW / CH,
      gapDeg: 65,
      texture: (mugTexture = new THREE.CanvasTexture(canvas))
    });
    mugTexture.wrapS = THREE.ClampToEdgeWrapping;
    mugTexture.minFilter = THREE.LinearFilter;
    mugGroup = built.group;
    mugScene.add(mugGroup);
  }

  function animate3D() {
    requestAnimationFrame(animate3D);
    if (isExportingGIF) return;
    if (mugGroup) mugGroup.rotation.y = mugRotY;
    mugRenderer.render(mugScene, mugCamera);
  }

  /* ---------------------------------------------------------
     Exportação do visualizador 3D — PNG / JPG / GIF (giro completo)
     --------------------------------------------------------- */
  function export3DStill(mime, filename) {
    mugRenderer.render(mugScene, mugCamera);
    mugRenderer.domElement.toBlob(function (blob) {
      if (blob) downloadBlob(blob, filename);
    }, mime, 0.92);
  }

  var GIF_WORKER_URL = "https://cdnjs.cloudflare.com/ajax/libs/gif.js/0.2.0/gif.worker.js";
  var gifWorkerBlobUrlPromise = null;
  function getGifWorkerBlobUrl() {
    if (!gifWorkerBlobUrlPromise) {
      gifWorkerBlobUrlPromise = fetch(GIF_WORKER_URL)
        .then(function (res) { if (!res.ok) throw new Error("worker fetch failed"); return res.blob(); })
        .then(function (blob) { return URL.createObjectURL(blob); });
    }
    return gifWorkerBlobUrlPromise;
  }

  var GIF_FRAME_COUNT = 36;
  var GIF_FRAME_DELAY = 70;

  function setExport3DBusy(busy, label) {
    var btn = document.getElementById("btn3DExport");
    btn.disabled = busy;
    var span = btn.querySelector("span");
    span.textContent = busy ? label : t("export3d.button", "Exportar");
  }

  /* Retorna uma Promise que resolve no próximo rAF real */
  function nextFrame() {
    return new Promise(function (resolve) { requestAnimationFrame(resolve); });
  }

  /* Retorna uma Promise que resolve com um HTMLImageElement carregado
     a partir de um dataURL — a forma mais confiável de passar frames
     pro gif.js (canvas WebGL → dataURL → Image → gif.addFrame) */
  function dataUrlToImage(dataUrl) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = reject;
      img.src = dataUrl;
    });
  }

  /* Captura os GIF_FRAME_COUNT quadros de uma volta completa.
     Fluxo por frame:
       1. Seta o ângulo e chama renderer.render() (síncrono — grava na GPU)
       2. Chama toDataURL() IMEDIATAMENTE (força flush da GPU, retorna pixels reais)
       3. Converte pra Image (assíncrono mas rápido)
       4. Adiciona ao gif com copy:true
       5. Aguarda nextFrame() antes de partir pro próximo ângulo, pra dar
          tempo ao browser respirar e evitar travar a aba durante a exportação */
  function captureMugFrames(gif) {
    var keepRotation = mugRotY;
    var frames = [];
    var i = 0;

    function captureNext() {
      if (i >= GIF_FRAME_COUNT) {
        frames.forEach(function (img) {
          gif.addFrame(img, { delay: GIF_FRAME_DELAY, copy: true });
        });
        mugRotY = keepRotation;
        return Promise.resolve();
      }
      var angle = (i / GIF_FRAME_COUNT) * Math.PI * 2;
      mugGroup.rotation.y = angle;
      mugGroup.updateMatrixWorld(true);
      mugRenderer.render(mugScene, mugCamera);

      /* toDataURL logo após render() — antes de qualquer await */
      var dataUrl = mugRenderer.domElement.toDataURL("image/png");
      i++;

      return dataUrlToImage(dataUrl).then(function (img) {
        frames.push(img);
        return nextFrame();
      }).then(captureNext);
    }

    return captureNext();
  }

  function exportMugGIF() {
    if (typeof GIF === "undefined") {
      alert("A biblioteca de GIF não carregou (verifique sua conexão com a internet).");
      return;
    }
    if (isExportingGIF) return;

    isExportingGIF = true;
    setExport3DBusy(true, t("export3d.generating_gif", "Gerando GIF…"));

    getGifWorkerBlobUrl().then(function (workerUrl) {
      /* Usar os pixels físicos do renderer (já inclui o devicePixelRatio).
         toDataURL() retorna uma imagem com essas dimensões exatas — se usarmos
         clientWidth/clientHeight (CSS pixels) o gif.js corta o canto superior
         esquerdo por não entender a diferença de escala. */
      var w = mugRenderer.domElement.width;
      var h = mugRenderer.domElement.height;

      var gif = new GIF({
        workers: 2,
        quality: 8,
        workerScript: workerUrl,
        width: w,
        height: h
      });

      return captureMugFrames(gif).then(function () {
        return new Promise(function (resolve) {
          gif.on("finished", function (blob) {
            downloadBlob(blob, "caneca-360.gif");
            resolve();
          });
          gif.render();
        });
      });
    }).catch(function (err) {
      console.error("Erro ao exportar GIF:", err);
      alert(t("export3d.gif_error", "Não foi possível exportar o GIF. Verifique sua conexão e tente novamente."));
    }).then(function () {
      isExportingGIF = false;
      setExport3DBusy(false);
    });
  }

  var exportDropdown3D = document.getElementById("exportDropdown3D");
  setupDropdown(document.getElementById("btn3DExport"), exportDropdown3D);
  exportDropdown3D.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-export3d]");
    if (!btn) return;
    closeAllDropdowns();
    var format = btn.getAttribute("data-export3d");
    if (format === "gif") exportMugGIF();
    else if (format === "png") export3DStill("image/png", "caneca-3d.png");
    else if (format === "jpg") export3DStill("image/jpeg", "caneca-3d.jpg");
  });

  /* ---------------------------------------------------------
     Inicialização
     --------------------------------------------------------- */
  var isRestoringEditorState = restoreEditorState();
  if (!isRestoringEditorState) render();
  loadSamples();
  init3D();
  updateUndoRedoButtons();
  refreshLayerList();

  /* Se o usuário sai da página (troca pra home, fecha a aba) antes
     do debounce dos saves disparar sozinho, o snapshot da caneca da
     home ficava desatualizado (e ela aparecia vermelha, como se
     nada tivesse sido desenhado ainda). Aqui força salvar na hora,
     sem esperar o timer, assim que a aba fica oculta/é fechada. */
  function flushPendingSaves() {
    if (designSaveTimer) { clearTimeout(designSaveTimer); designSaveTimer = null; saveDesignSnapshot(); }
    if (editorSaveTimer) { clearTimeout(editorSaveTimer); editorSaveTimer = null; saveEditorState(); }
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") flushPendingSaves();
  });
  window.addEventListener("pagehide", flushPendingSaves);

})();
