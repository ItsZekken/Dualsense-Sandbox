import test from 'node:test';
import assert from 'node:assert/strict';
import { getChassisSpec } from '../data/chassis';
import { getStageDefinition } from '../data/stages';
import { RPM_PLAYER_LED_MASKS, computeHapticsFromPhysics } from './haptics';
import { createInitialVehicleState } from './physics';

test('computeHapticsFromPhysics engages L2 ABS shudder, R2 breakaway flutter, and asymmetric curb rumble', () => {
  const stage = getStageDefinition('passo-alpina');
  const chassis = getChassisSpec('s15-spec');
  const base = createInitialVehicleState(stage, chassis);

  const gripCmd = computeHapticsFromPhysics(
    { ...base, speedKmh: 120, rpmRatio: 0.45, tractionBreakaway: false, absActive: false },
    chassis,
    1.0,
    true
  );
  assert.equal(gripCmd.r2.mode, 0x01);
  assert.equal(gripCmd.l2.mode, 0x01);
  assert.ok(
    RPM_PLAYER_LED_MASKS.includes(gripCmd.playerLedMask as (typeof RPM_PLAYER_LED_MASKS)[number])
  );

  const limitCmd = computeHapticsFromPhysics(
    {
      ...base,
      speedKmh: 130,
      rpmRatio: 0.96,
      rearSlipRatio: 0.8,
      tractionBreakaway: true,
      absActive: true,
      leftCurbHit: true,
      rightCurbHit: false,
      curbPhase: 0.25,
    },
    chassis,
    1.0,
    true
  );
  assert.equal(limitCmd.r2.mode, 0x06, 'R2 should flutter on rear traction breakaway');
  assert.equal(limitCmd.l2.mode, 0x06, 'L2 should fire mechanical ABS kickback');
  assert.ok(
    limitCmd.rumbleLeftLow > limitCmd.rumbleRightHigh,
    'Left curb should pulse left motor harder than right'
  );
  assert.equal(limitCmd.playerLedMask, 0x1f, 'Near redline should illuminate all 5 player LEDs');
});
