import { eq3 } from './eq3';
import { registerEffect } from './registry';
import { autotune, compressor, delay, filter, gate, reverb } from './voice/effects';

[autotune, gate, filter, eq3, compressor, delay, reverb].forEach(registerEffect);
// Étape 3 : effets guitare / basse. Outils automatiques : registerTool(monOutil)
