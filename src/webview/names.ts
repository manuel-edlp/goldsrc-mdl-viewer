/** Nombres y textos equivalentes a los del SDK y los archivos QC. */
import { t } from './l10n.js';
import type { Attachment, Hitbox, StudioModel, Vec3 } from './mdl.js';

/** studiohdr_t::flags, en orden de bit. */
const MODEL_FLAGS = [
  'Rocket Trail', 'Grenade Smoke', 'Gib Blood', 'Model Rotate', 'Green Trail', 'Zombie Blood',
  'Orange Trail', 'Purple Trail', 'No Shade Light', 'Hitbox Collision', 'Force Skylight'
];

/** Orden de activity.h. */
const ACTIVITIES = (
  'RESET IDLE GUARD WALK RUN FLY SWIM HOP LEAP FALL LAND STRAFE_LEFT STRAFE_RIGHT ROLL_LEFT ROLL_RIGHT ' +
  'TURN_LEFT TURN_RIGHT CROUCH CROUCHIDLE STAND USE SIGNAL1 SIGNAL2 SIGNAL3 TWITCH COWER SMALL_FLINCH ' +
  'BIG_FLINCH RANGE_ATTACK1 RANGE_ATTACK2 MELEE_ATTACK1 MELEE_ATTACK2 RELOAD ARM DISARM EAT DIESIMPLE ' +
  'DIEBACKWARD DIEFORWARD DIEVIOLENT BARNACLE_HIT BARNACLE_PULL BARNACLE_CHOMP BARNACLE_CHEW SLEEP ' +
  'INSPECT_FLOOR INSPECT_WALL IDLE_ANGRY WALK_HURT RUN_HURT HOVER GLIDE FLY_LEFT FLY_RIGHT DETECT_SCENT ' +
  'SNIFF BITE THREAT_DISPLAY FEAR_DISPLAY EXCITED SPECIAL_ATTACK1 SPECIAL_ATTACK2 COMBAT_IDLE WALK_SCARED ' +
  'RUN_SCARED VICTORY_DANCE DIE_HEADSHOT DIE_CHESTSHOT DIE_GUTSHOT DIE_BACKSHOT FLINCH_HEAD FLINCH_CHEST ' +
  'FLINCH_STOMACH FLINCH_LEFTARM FLINCH_RIGHTARM FLINCH_LEFTLEG FLINCH_RIGHTLEG'
).split(' ');

const HITGROUPS = [
  t('generic'), t('head'), t('chest'), t('stomach'), t('left arm'), t('right arm'),
  t('left leg'), t('right leg'), t('shield')
];

export function flagNames(flags: number): string[] {
  const names = MODEL_FLAGS.filter((_, bit) => flags & (1 << bit));
  const unknown = (flags & ~((1 << MODEL_FLAGS.length) - 1)) >>> 0;
  if (unknown) names.push('0x' + unknown.toString(16));
  return names;
}

export function activityName(activity: number): string {
  return ACTIVITIES[activity] ? 'ACT_' + ACTIVITIES[activity] : `Activity ${activity}`;
}

export function hitgroupName(group: number): string {
  return HITGROUPS[group] ?? t('unknown');
}

export function qcHitbox(model: StudioModel, h: Hitbox): string {
  return `$hbox ${h.group} "${model.bones[h.bone].name}" ${qcVec(h.min)} ${qcVec(h.max)}`;
}

export function qcAttachment(model: StudioModel, a: Attachment): string {
  return `$attachment ${a.index} "${model.bones[a.bone].name}" ${qcVec(a.origin)}`;
}

function qcVec(v: Vec3): string {
  // "+ 0" evita escribir -0.000000.
  return v.map(n => (Math.round(n * 1e6) / 1e6 + 0).toFixed(6)).join(' ');
}

/** Valor de pev->body que produce la combinación elegida. */
export function bodyValue(model: StudioModel, bodies: number[]): number {
  return model.bodyParts.reduce((sum, bp, i) => sum + bp.base * (bodies[i] ?? 0), 0);
}

/** Inversa de bodyValue, con la misma cuenta que hace el motor. */
export function bodiesFromValue(model: StudioModel, value: number): number[] {
  return model.bodyParts.map(bp =>
    bp.base > 0 && bp.models.length > 0 ? Math.floor(value / bp.base) % bp.models.length : 0);
}
