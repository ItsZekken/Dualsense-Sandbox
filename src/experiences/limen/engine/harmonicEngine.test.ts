import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORLDS,
  createInitialSingularityState,
  getWorldConfig,
  midiToFreq,
  midiToNoteName,
  quantizeTouchpadNote,
  resolveModulation,
  selectChordFromStick,
  updateSingularityState,
  voiceLeadChord,
} from './harmonicEngine';

test('defines all 4 distinct Sonic Worlds with complete harmonic vocabularies', () => {
  assert.equal(WORLDS.length, 4);
  assert.equal(WORLDS[0].code, '01 // NOCTURNE');
  assert.equal(WORLDS[1].code, '02 // GLASS');
  assert.equal(WORLDS[2].code, '03 // MONOLITH');
  assert.equal(WORLDS[3].code, '04 // FRACTAL');

  for (const world of WORLDS) {
    assert.equal(world.chords.sectors.length, 8);
    assert.equal(world.chords.center.pitchClasses.length, 5);
  }
});

test('nearest-neighbor voice-leading minimizes semitone jumps across chord transitions', () => {
  const world = getWorldConfig(0); // NOCTURNE (G minor)
  const gm9 = voiceLeadChord(null, world.chords.center.pitchClasses, 0);
  assert.equal(gm9.length, 5);
  // Bass root should be G (pc 7)
  assert.equal(gm9[0] % 12, 7);

  // Transition Gm9 -> EbMaj7#11 should glide smoothly with small average voice movement
  const ebMaj7 = voiceLeadChord(gm9, world.chords.sectors[0].pitchClasses, 0);
  assert.equal(ebMaj7.length, 5);
  assert.equal(ebMaj7[0] % 12, 3); // Eb root

  let upperDisplacement = 0;
  for (let i = 1; i < 5; i++) {
    upperDisplacement += Math.abs(ebMaj7[i] - gm9[i]);
  }
  // Average upper voice movement should be very smooth (<= 2.5 semitones per voice)
  assert.ok(upperDisplacement <= 10, `Expected smooth voice leading, got displacement ${upperDisplacement}`);
});

test('selectChordFromStick handles center, 8 radial sectors, and face-button modulations', () => {
  const world = getWorldConfig(1); // GLASS
  const center = selectChordFromStick(world, 0, 0, 'none', null, 0);
  assert.equal(center.chordName, 'DMaj9');
  assert.equal(center.sectorIndex, -1);

  const east = selectChordFromStick(world, 0.9, 0, 'none', center.midiNotes, 0);
  assert.equal(east.sectorIndex, 0);
  assert.equal(east.chordName, world.chords.sectors[0].name);

  const dominant = selectChordFromStick(world, 0.9, 0, 'dominant', east.midiNotes, 0);
  assert.equal(dominant.chordName, world.chords.dominant.name);
  assert.equal(dominant.modulation, 'dominant');
});

test('quantizeTouchpadNote strictly yields pitch classes in active chord extensions', () => {
  const world = getWorldConfig(0);
  const harmony = selectChordFromStick(world, 0, 0, 'none', null, 0);
  const extSet = new Set(harmony.extensions.map((pc) => ((pc % 12) + 12) % 12));

  for (let x = 0; x <= 1.0; x += 0.1) {
    for (let y = 0; y <= 1.0; y += 0.25) {
      const midi = quantizeTouchpadNote(harmony, x, y, 0);
      assert.ok(midi >= 60 && midi <= 103);
      assert.ok(extSet.has(midi % 12), `MIDI ${midi} (pc ${midi % 12}) not in extensions`);
    }
  }
});

test('Resonance Singularity charges past wall, arms, and resolves cleanly on R2 release', () => {
  let state = createInitialSingularityState();
  assert.equal(state.phase, 'idle');

  // Hold dominant modulation (Square) and push R2 past 0.72 wall for 2.6 seconds
  for (let i = 0; i < 26; i++) {
    const step = updateSingularityState(state, 0.1, 0.85, 'dominant');
    state = step.next;
    assert.equal(step.justResolved, false);
  }
  assert.equal(state.phase, 'armed');
  assert.equal(state.charge, 1);

  // Release R2 below 0.52 -> fires colossal consonant resolution!
  const release = updateSingularityState(state, 0.05, 0.1, 'none');
  assert.equal(release.justResolved, true);
  assert.equal(release.next.phase, 'resolving');
  assert.equal(release.next.resolutionDecay, 1);
  assert.equal(release.next.flashIntensity, 1);
});

test('MIDI helpers handle pitch conversion and note naming safely', () => {
  assert.ok(Math.abs(midiToFreq(69) - 440) < 0.001);
  assert.equal(midiToNoteName(60), 'C4');
  assert.equal(midiToNoteName(58, false), 'Bb3');
  assert.equal(midiToNoteName(61, true), 'C#4');
  assert.equal(resolveModulation({ cross: true, circle: false, square: true, triangle: false }), 'dominant');
});
