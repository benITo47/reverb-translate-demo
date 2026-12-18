# Reverb-TTS ruNNtime Space

Source of [software-mansion/Reverb-TTS-runntime](https://huggingface.co/spaces/software-mansion/Reverb-TTS-runntime),
a static Space that runs Reverb in the browser on WebGPU through ruNNtime. Weights load from HF at runtime, so
`dist/` is about 1.3 MB.

`public/README.md` is the Space card. `public/voices/` mirrors `voices/` in the HF model repo.

## ruNNtime dependency

`runntime` is 0.3.1 (`af9e087` on GitHub) plus `patches/runntime-0.3.1.patch`: JC's nine Whisper commits from
[`chmjkb/runntime@chmjkb/whisper-small`](https://github.com/chmjkb/runntime) and a `speed` option on `synthesize`
(the take's length divided by it, as in react-native-executorch). `scripts/runntime.sh` clones 0.3.1, applies the
patch with `git am`, builds, and packs `.runntime/runntime.tgz`, which `package.json` installs. Drop it for the npm
package once a release ships both.

To change the patch, commit on top of the `git am` result in `.runntime/`, then
`git -C .runntime format-patch --stdout af9e087 > patches/runntime-0.3.1.patch` and rerun the script.

## Develop and deploy

```bash
sh scripts/runntime.sh   # needs pnpm
npm install
npm run dev     # Chrome or Edge
npm run build   # type-checks, writes dist/
```

Upload with the Python library; `hf upload` tries to create a Gradio Space and gets a 402:

```bash
python3 -c 'from huggingface_hub import HfApi; print(HfApi().upload_folder(repo_id="software-mansion/Reverb-TTS-runntime", repo_type="space", folder_path="dist", commit_message="Update the build").commit_url)'
```

## Product Fest demo: `translate.html`

You say a sentence, and the laptop says it back in the six other languages, one after another, in your own voice.
Whisper small hears it, versorMT-EU10 translates it, and Reverb clones the voice from the same recording. The page
talks in the language picked under the language picker in the footer (`src/translateCopy.ts`; Claude wrote the
translations and no native speaker has checked them). Everything runs on the GPU through ruNNtime 0.5.0 from npm, which
ships Whisper and versorMT. The patched 0.3.1 build isn't needed any more, but it had the speaking pace, so filmed takes
now come out at the model's own pace.

```bash
./demo.sh       # installs on the first run, starts, and opens http://localhost:5173/translate.html in Chrome
```

- The first load downloads about 1.5 GB into the browser's cache. After that, the page loads in a few seconds,
  offline too.
- Pick the directional microphone in the footer. The page turns off the browser's noise suppression, so the clone
  hears the voice as it is.
- Keys: **Space** records and stops (the recording stops by itself at 12 s), **1-7** play a language and stop the
  automatic tour, **N** forgets the visitor's voice.
- Whisper small mishears rare words. Click the transcript, fix it, and press **Enter**: the page translates the fixed
  text and clones the voice again from it.
- A recording too quiet to hold speech isn't transcribed: on silence, Whisper makes up a looping sentence.
- To rehearse without a microphone, run `__feed('/takes/take-1000000000001.wav')` (English) or
  `take-1000000000002.wav` (German) in the console.
