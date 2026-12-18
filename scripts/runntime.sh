#!/bin/sh
# Builds runntime 0.3.1 with patches/runntime-0.3.1.patch (Whisper small, the speed option) into .runntime/runntime.tgz,
# which package.json installs. Run it before `npm install`, and again after changing the patch.
set -e
cd "$(dirname "$0")/.."
REV=af9e0876f547fa808fc3369d645a15f4c70a8be6 # the commit published as runntime 0.3.1 on npm

rm -rf .runntime
git clone -q https://github.com/software-mansion/runntime.git .runntime
cd .runntime
git -c advice.detachedHead=false checkout -q "$REV"
git -c user.name=patch -c user.email=patch@localhost am -q ../patches/runntime-0.3.1.patch
pnpm install --frozen-lockfile
pnpm --filter runntime build
cd packages/runntime
pnpm pack --pack-destination ../..
mv ../../runntime-*.tgz ../../runntime.tgz
