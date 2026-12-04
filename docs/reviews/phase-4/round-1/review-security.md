# Security and privacy · phase 4 · round 1
Score: 8/10. No Blocking item.

Polish:
1. download.py: limit yt-dlp to the YouTube extractor (allowed_extractors); refuse live/upcoming/post_live streams; tests.
2. helperProcess/videoIpc: a timeout must stop the helper; delete *.part and *.ytdl after cancel or failure.
3. videoStore.addDownload: reject extensions not in VIDEO_EXTENSIONS.
4. Downloaded videos never removed: delete after the draft is saved, or old files at start; clear video-tmp/*.jpg.
5. Committed __pycache__/*.pyc (13 files): gitignore and git rm --cached.
6. Python wheels pinned by version only: add hashes and --require-hashes.
7. saveDraft source (url/fileName) comes from the renderer: have main build it from videoId.
8. Helper answer over 1 MB is dropped and the request waits its full timeout: reject at once with a plain sentence.

Passed: no secrets, clean helper env, hardened Electron, renderer holds only a video id, https YouTube links checked twice, test hooks off when packaged, review screen kept, site name never in app.
