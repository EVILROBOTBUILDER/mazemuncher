# Maze Muncher — jumex.org/mazemuncher

Fleet worker build (2026-12-10). Original-code homage to the classic maze-chase
arcade genre. No copyrighted sprites, names, audio or assets: everything is drawn
with Canvas 2D from scratch and every sound is a WebAudio synth voice.

Name: **Maze Muncher**. Enemies are **chasers** with original personalities:
Hunter, Shadow, Sly and Patrol.

## Stack decision (mirrors OpenBert)
- Vite + TypeScript + vanilla, Canvas 2D.
- WebAudio synth SFX, no audio files.
- Static build, `base: '/mazemuncher/'`,
  deploy target `nest:/var/www/jumex-landing/mazemuncher/`.
- Route on nest mirrors `/openbert/*` in `/etc/caddy/conf.d/jumex.conf`.

## Controls
Arrows / WASD, touch swipe. `P` pause, `M` mute, `Enter` start/restart.

## Game rules
3 lives; 10 pts per pellet, 50 per energizer; frightened chain 200/400/800/1600;
fruit bonus per level; level clear speeds the chasers up.
