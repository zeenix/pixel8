"use strict";
// The bridge to the core, the WebAssembly module that does all of the editing: starting it, and
// moving bytes, text and pictures in and out of its memory. The core's memory can grow and move in
// any call, so nothing here keeps a view of it.

// The core's functions, by the names it exports.
let wasm = null;

// Whether a call has trapped. The core is in an unknown state then and takes no more calls.
let coreStopped = false;

// Starts the core that the build put into the page. `onStop` is called once, with the error, if a
// call into it ever traps.
async function startCore(onStop) {
  const data = document.getElementById("core");
  const module = bytesFromBase64(data.textContent);
  data.remove();
  const { instance } = await WebAssembly.instantiate(module, {});
  const guarded = { memory: instance.exports.memory };
  for (const [name, call] of Object.entries(instance.exports)) {
    if (typeof call === "function") guarded[name] = guard(call, onStop);
  }
  wasm = guarded;
}

function guard(call, onStop) {
  return (...args) => {
    if (coreStopped) throw new Error("The editor has stopped.");
    try {
      return call(...args);
    } catch (error) {
      coreStopped = true;
      onStop(error);
      throw error;
    }
  };
}

// Hands bytes to the next call that takes input. False if they are too many for the core.
function putBytes(bytes) {
  const at = wasm.pixel8_edit_input(bytes.length);
  if (at === 0) return false;
  new Uint8Array(wasm.memory.buffer, at, bytes.length).set(bytes);
  return true;
}

function putText(text) {
  return putBytes(new TextEncoder().encode(text));
}

// A copy of what the last call that has output put out.
function outBytes() {
  const at = wasm.pixel8_edit_output_ptr();
  return new Uint8Array(wasm.memory.buffer, at, wasm.pixel8_edit_output_len()).slice();
}

function outText() {
  return new TextDecoder().decode(outBytes());
}

function readState() {
  wasm.pixel8_edit_state();
  return JSON.parse(outText());
}

// The document as the bytes of an assets.pixel8.json file.
function documentBytes() {
  wasm.pixel8_edit_save();
  return outBytes();
}

// Copies the RGBA picture at an address in the core's memory to a canvas of the same size.
function blit(at, canvas) {
  const { width, height } = canvas;
  const pixels = new Uint8ClampedArray(wasm.memory.buffer, at, width * height * 4).slice();
  canvas.getContext("2d").putImageData(new ImageData(pixels, width, height), 0, 0);
}

function bytesFromBase64(text) {
  const chars = atob(text);
  const bytes = new Uint8Array(chars.length);
  for (let i = 0; i < chars.length; i++) bytes[i] = chars.charCodeAt(i);
  return bytes;
}
