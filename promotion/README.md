# Promotion assets

This folder contains the reproducible source for the public launch assets of `dsh-auto-recovery`.

## What is here

| File | Purpose |
|---|---|
| `build_media.py` | Draws the posters, Social Preview card, 10-second looping GIFs and 36-second 720p videos with Pillow and ffmpeg |
| `poster-zh.png`, `poster-en.png` | 1280×720 shareable posters |
| `demo-zh.mp4`, `demo-en.mp4` | 36-second H.264 videos (1280×720, 24 fps) |
| `launch-zh.md`, `launch-en.md` | Ready-to-post launch copy for Chinese and English communities |
| `../docs/demo.gif`, `../docs/demo-en.gif` | 10-second loops embedded at the top of each README |
| `../assets/social-preview.png` | 1280×640 GitHub Social Preview image |

## Rebuild

Requirements: Python 3.12+, Pillow and a working `ffmpeg` on `PATH`. If ffmpeg is not installed globally, install the bundled binary with:

```sh
python -m pip install imageio-ffmpeg
python promotion/build_media.py --lang all --gif --video
```

Useful flags:

```sh
python promotion/build_media.py --lang zh --stills   # posters + Social Preview only
python promotion/build_media.py --lang zh --gif      # 10-second GIF
python promotion/build_media.py --lang zh --video    # 36-second MP4
```

The script uses Windows system fonts (`Microsoft YaHei` and `Segoe UI Symbol`) and the existing brand banner, icon and real settings screenshot from the repository.

## Claims used in the media

- Error recovery is enabled by default, with at most 2 attempts and capped exponential backoff.
- Recovery after an unexpected interruption is opt-in and off by default.
- The continuation prompt asks the model to verify existing results and unfinished tool calls first.
- Manual stops are not resumed unless explicitly enabled; subagents are ignored by default.
- Recovery operates at the conversation level. It does not roll back tool side effects or restore deleted files, and it consumes model quota.
