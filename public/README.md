---
title: Reverb-TTS on ruNNtime
emoji: 🔊
colorFrom: indigo
colorTo: blue
sdk: static
app_file: index.html
pinned: false
license: cc-by-nc-4.0
short_description: Reverb-TTS voice cloning on your GPU through WebGPU
models:
- software-mansion/Reverb-TTS
- software-mansion/higgs-audio-v2-tokenizer-Reverb
---

# Reverb-TTS on ruNNtime

Pick a preset voice or record your own, then type text for it to speak.
[Reverb-TTS](https://huggingface.co/software-mansion/Reverb-TTS) runs on your own GPU through WebGPU with
[ruNNtime](https://docs.swmansion.com/runntime/zoo/text-to-speech/). It needs a browser with WebGPU, such as Chrome or Edge on a desktop.

The page downloads Reverb (int4, int8 or fp16, picked under the voices) and the Higgs Audio v2 codec from Hugging Face
the first time, then keeps them in your browser's cache.
