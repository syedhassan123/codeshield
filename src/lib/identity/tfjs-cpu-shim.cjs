/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * face-api's Node build requires @tensorflow/tfjs-node.
 * That native binding has no Node 24 Windows prebuild here, and this machine
 * has no Visual Studio toolchain, so this file stands in for it.
 * It exports the plain TensorFlow.js build. The CPU backend stays registered
 * as the fallback. The WASM backend is registered on the same module when
 * the identity engine asks for it, which keeps the 128-number descriptor.
 */
const Module = require("node:module");
const path = require("node:path");
const tf = require("@tensorflow/tfjs");
require("@tensorflow/tfjs-backend-cpu");

const shimPath = path.join(
  process.cwd(),
  "src/lib/identity/tfjs-cpu-shim.cjs",
);
let tfjsHooked = false;

function installCpuTensorflowHook() {
  if (tfjsHooked) return;
  tfjsHooked = true;
  const original = Module._resolveFilename;
  Module._resolveFilename = function (request, parent, isMain, options) {
    if (request === "@tensorflow/tfjs-node") return shimPath;
    return original.call(this, request, parent, isMain, options);
  };
}

function loadFaceApiRuntime() {
  installCpuTensorflowHook();
  return require("@vladmandic/face-api");
}

function prepareWasmBackend() {
  const wasm = require("@tensorflow/tfjs-backend-wasm");
  const dist = path.join(
    process.cwd(),
    "node_modules",
    "@tensorflow",
    "tfjs-backend-wasm",
    "dist",
  );
  // One thread matches the measured Node path and avoids the worker build.
  wasm.setThreadsCount(1);
  wasm.setWasmPaths(`${dist}${path.sep}`);
  return wasm;
}

module.exports = tf;
module.exports.loadFaceApiRuntime = loadFaceApiRuntime;
module.exports.prepareWasmBackend = prepareWasmBackend;
