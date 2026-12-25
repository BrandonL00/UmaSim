// Fitted offline from manually verified rank glyphs using scripts/train-rank-model.py.
// The interval between thresholds is an explicit abstention region.
export const ringModel = { singleMax: 0.029017857143, doubleMin: 0.164434523810 } as const;

// Relaxed soft-stroke fallback, trained on original and lossy augmented
// crops with source builds grouped. Used only when the strict model abstains.
export const softRingModel = { doubleMin: 0.116421568627 } as const;
