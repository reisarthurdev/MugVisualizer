#!/usr/bin/env node
/*
 * Gera assets/samples/manifest.json a partir dos arquivos de imagem
 * que estiverem dentro de assets/samples/.
 *
 * Por quê isso existe: o site é hospedado como arquivos estáticos
 * (GitHub Pages), então o navegador NÃO consegue listar sozinho o
 * que tem dentro de uma pasta — ele só sabe pedir um arquivo se
 * souber o nome exato. Por isso o editor (e a home) não leem a
 * pasta diretamente: eles pedem "assets/samples/manifest.json",
 * que é uma lista com os nomes dos arquivos. Sem esse manifest.json
 * atualizado, as imagens que você colocar na pasta simplesmente não
 * aparecem em "Amostras" nem no fundo animado da home.
 *
 * Uso: sempre que adicionar/remover imagens em assets/samples/,
 * rode (na raiz do projeto):
 *
 *   node generate-manifest.js
 *
 * e suba o manifest.json atualizado junto com as imagens nas
 * próximas alterações no site.
 */
"use strict";

var fs = require("fs");
var path = require("path");

var SAMPLES_DIR = path.join(__dirname, "assets", "samples");
var MANIFEST_PATH = path.join(SAMPLES_DIR, "manifest.json");
var EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"];

if (!fs.existsSync(SAMPLES_DIR)) {
  console.error("Pasta não encontrada: " + SAMPLES_DIR);
  console.error("Crie assets/samples/ e coloque as imagens lá antes de rodar este script.");
  process.exit(1);
}

var files = fs.readdirSync(SAMPLES_DIR)
  .filter(function (name) {
    if (name === "manifest.json") return false;
    if (name.charAt(0) === ".") return false;
    return EXTENSIONS.indexOf(path.extname(name).toLowerCase()) !== -1;
  })
  .sort(function (a, b) { return a.localeCompare(b, "pt-BR"); });

fs.writeFileSync(MANIFEST_PATH, JSON.stringify(files, null, 2) + "\n", "utf8");

console.log("assets/samples/manifest.json atualizado com " + files.length + " imagem(ns):");
files.forEach(function (f) { console.log("  - " + f); });
