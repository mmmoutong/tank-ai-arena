// Shared by the file picker, the worker's graph checks and the match scheduler.
export const modelLimit = 16 * 1024 * 1024
export const maxMacs = 4_000_000
export const maxActivations = 2_000_000
export const maxNodes = 256
export const modelSizeLabel = `${modelLimit / 1024 / 1024} MiB`
export const macLabel = `${maxMacs / 10000} 万次乘加`
