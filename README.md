# One Image: A Friendly Robot Trying to Bake Bread

![make.fun competition](https://make.fun/badge/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef.svg)
![rank](https://make.fun/badge/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef/pumagin/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef/rank.svg)
![reward](https://make.fun/badge/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef/pumagin/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef/reward.svg)

Entry for the [make.fun](https://make.fun/?ref=z9221bm1) competition
**One Image: A Friendly Robot Trying to Bake Bread**
(`u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef`).
Referral code: `z9221bm1`.

A tiny, earnest, flour-dusted kitchen robot stands on a stack of cookbooks
and hoists its hilariously lopsided first sourdough loaf overhead like a
trophy — one arm straining under the tray, the other fist pumping the air,
a little flag planted in the loaf's enormous bulge while its sad tip flops
over the tray edge. A chalkboard announces: MY FIRST LOAF!

## How it works

`main.ts` is a self-contained Node program (no dependencies, no network):
a small signed-distance-field painter draws the scene shape by shape with
antialiased edges, and a hand-rolled PNG encoder writes the result.

```sh
node main.ts            # writes /output/entry.png
MAKEFUN_OUTPUT_DIR=out node main.ts   # writes ./out/entry.png instead
```

Output: one 1024×1024 RGB PNG, well under the 1 MiB gate.

## License

MIT — see [LICENSE](LICENSE).
