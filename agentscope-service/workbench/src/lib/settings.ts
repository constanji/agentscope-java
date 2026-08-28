export type DataMode = 'api' | 'mock';

const MODE_KEY = 'workbench_data_mode';

export function loadDataMode(): DataMode {
  return localStorage.getItem(MODE_KEY) === 'api' ? 'api' : 'mock';
}

export function saveDataMode(mode: DataMode): void {
  localStorage.setItem(MODE_KEY, mode);
  window.dispatchEvent(new Event('workbench-settings-change'));
}

export function isMockMode(): boolean {
  return loadDataMode() === 'mock';
}
