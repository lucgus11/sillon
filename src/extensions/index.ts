import { eq3 } from './eq3';
import { amp, chorus, pedal, phaser, tremolo } from './guitar/effects';
import { registerEffect } from './registry';
import { autotune, compressor, delay, filter, gate, reverb } from './voice/effects';

[autotune, gate, filter, eq3, compressor, pedal, amp, chorus, phaser, tremolo, delay, reverb].forEach(registerEffect);
// Outils automatiques : registerTool(monOutil)
