// The contract between the app shell and a scene. A scene is one folder under
// src/scenes/ whose index.ts default-exports a SceneDef.
import type * as THREE from 'three';
import type { World } from './world';
import type { PixelCamera } from './kit';
import type { StyleId } from './audio';

/** The musical character of a scene; the audio engine composes from it. */
export interface Mood {
  scale: 'major' | 'lydian' | 'mixolydian' | 'dorian' | 'aeolian';
  /** Root note choices as MIDI numbers, around 48-55. */
  roots: number[];
  bpm: [number, number];
  lead: 'bell' | 'celesta' | 'marimba' | 'kalimba' | 'flute';
  /** The ambient sound bed under the music. */
  bed: 'wind' | 'breeze' | 'hearth' | 'underwater' | 'village' | 'road';
  /** Melody busyness 0..1 (default 0.5). */
  density?: number;
  /** Pad brightness as a lowpass cutoff in Hz (default 1200). */
  padCutoff?: number;
  /** The scene's default music style (default 'ambient'). */
  style?: StyleId;
}

export interface SceneOpts {
  /** Freeze the time of day at 0..1 (for screenshots). */
  time?: number;
  /** Seconds for a full day cycle. */
  cycle?: number;
  /** Initial low-res render size, so the scene can place things in view. */
  lowW: number;
  lowH: number;
  /**
   * How much vegetation the viewer wants, 0 (open) .. 1 (wooded); 0.5 is the
   * scene's own balance. From the "trees" slider. Scenes read it while building
   * (it changes the world, so the app reloads in place when it moves).
   */
  flora?: number;
}

export interface SceneHandle {
  scene: THREE.Scene;
  camera: THREE.Camera;
  /** World holds night, gust and the sound hook the app wires to audio. */
  world: World;
  /** If given, the app can pan (arrows, drag) and zoom (wheel, + and -) this camera. */
  view?: PixelCamera;
  resize(lowW: number, lowH: number): void;
  update(dt: number, t: number): void;
  /**
   * The viewer touching the world (not a character) at ground point (x, z):
   * 'tap' is a click on empty ground; 'start', 'move', 'end' are a stroke in draw
   * mode. Optional: a scene without it just ignores touches. See engine/touch.ts.
   */
  touch?(t: Touch): void;
}

export interface Touch {
  phase: 'tap' | 'start' | 'move' | 'end';
  x: number;
  z: number;
}

export interface SceneDef {
  title: string;
  mood: Mood;
  /** Which viewer options this scene reads; the app hides the controls of those it doesn't. */
  uses?: { flora?: boolean };
  create(seed: number, opts: SceneOpts): SceneHandle;
}
