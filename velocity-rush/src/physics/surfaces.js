/**
 * Straßenbeläge und ihre physikalischen Eigenschaften.
 *
 * mu            – Reibwert-Faktor relativ zum Reifen-Grundreibwert (Asphalt = 1)
 * peakSlipScale – Schlupf, bei dem die maximale Kraft erreicht wird (lose Beläge: später)
 * shapeC        – Pacejka-Formfaktor C: höher = stärkerer Kraftabfall nach dem Maximum
 * rollRes       – Rollwiderstandsbeiwert (Crr)
 * roughness     – Unebenheit in Metern (für Federungsanregung)
 * sinkDrag      – Einsinkwiderstand (N pro m/s bei 3000 N Radlast)
 */
export const SURFACES = {
  asphalt: {
    id: 'asphalt', name: 'Asphalt',
    mu: 1.0, peakSlipScale: 1.0, shapeC: 1.45, shapeE: 0.2,
    rollRes: 0.012, roughness: 0.0015, sinkDrag: 0,
    color: 0x3a3d42,
  },
  kerb: {
    id: 'kerb', name: 'Randstein',
    mu: 0.92, peakSlipScale: 1.0, shapeC: 1.45, shapeE: 0.2,
    rollRes: 0.016, roughness: 0.008, sinkDrag: 0,
    color: 0xd23b2f,
  },
  gravel: {
    id: 'gravel', name: 'Schotter',
    mu: 0.64, peakSlipScale: 1.8, shapeC: 1.18, shapeE: 0.0,
    rollRes: 0.045, roughness: 0.012, sinkDrag: 26,
    color: 0xb8a684,
  },
  grass: {
    id: 'grass', name: 'Gras',
    mu: 0.46, peakSlipScale: 1.5, shapeC: 1.22, shapeE: 0.0,
    rollRes: 0.07, roughness: 0.02, sinkDrag: 16,
    color: 0x4f7a3a,
  },
};

export function getSurface(id) {
  return SURFACES[id] || SURFACES.asphalt;
}
