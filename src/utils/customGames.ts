export interface CustomGame {
  id: string;
  name: string;
  description: string;
  length: 'Fast' | 'Average' | 'Slow';
  allowFreeSpace: boolean;
  allowRotations: boolean;
  rotations?: number[];
  exactPattern: boolean;
  pattern: number[][];
  patterns: number[][][];
  createdAt: string;
}

const STORAGE_KEY = 'customBingoGames';
export const CUSTOM_GAMES_UPDATED_EVENT = 'customGamesUpdated';

export const getCustomGames = (): CustomGame[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
};

export const saveCustomGame = (game: CustomGame): void => {
  const games = getCustomGames().filter(existing => existing.id !== game.id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify([...games, game]));
};

export const mergeCustomGames = (games: CustomGame[]): boolean => {
  const existing = getCustomGames();
  const merged = [...existing];
  games.forEach(game => {
    const index = merged.findIndex(existingGame => existingGame.id === game.id);
    if (index >= 0) merged[index] = game;
    else merged.push(game);
  });
  const serialized = JSON.stringify(merged);
  const changed = serialized !== JSON.stringify(existing);
  if (changed) {
    localStorage.setItem(STORAGE_KEY, serialized);
    window.dispatchEvent(new Event(CUSTOM_GAMES_UPDATED_EVENT));
  }
  return changed;
};

// Pulls the account's saved games into this browser's cache; failures are ignored since the cache still works.
export const syncCustomGamesFromServer = async (serverUrl: string, authToken: string): Promise<void> => {
  if (!serverUrl.trim() || !authToken.trim()) return;
  const httpUrl = serverUrl.trim().replace('ws://', 'http://').replace('wss://', 'https://');
  try {
    const response = await fetch(`${httpUrl}/host/saved-games`, { headers: { Authorization: authToken.trim() } });
    if (!response.ok) return;
    const payload = await response.json();
    mergeCustomGames(Array.isArray(payload) ? payload : payload.games || []);
  } catch {
    // Offline or unreachable server
  }
};

const normalize = (pattern: number[][]) => {
  const minRow = Math.min(...pattern.map(([row]) => row));
  const minCol = Math.min(...pattern.map(([, col]) => col));
  return pattern.map(([row, col]) => [row - minRow, col - minCol]).sort(([aRow, aCol], [bRow, bCol]) => aRow - bRow || aCol - bCol);
};

const rotate = (pattern: number[][]) => normalize(pattern.map(([row, col]) => [col, 4 - row]));
const rotateInPlace = (pattern: number[][]) => pattern.map(([row, col]) => [col, 4 - row]).sort(([aRow, aCol], [bRow, bCol]) => aRow - bRow || aCol - bCol);

export const ROTATION_ANGLES = [90, 180, 270];

// Games saved before per-angle selection only have allowRotations.
export const getGameRotations = (game: Pick<CustomGame, 'allowRotations' | 'rotations'>): number[] =>
  game.rotations ?? (game.allowRotations ? ROTATION_ANGLES : []);

const rotateTimes = (pattern: number[][], angle: number, step: (shape: number[][]) => number[][]) => {
  let shape = pattern;
  for (let index = 0; index < angle / 90; index++) shape = step(shape);
  return shape;
};

export const getPatternRotations = (pattern: number[][], rotations: number[]): number[][][] => {
  if (pattern.length === 0) return [];
  const base = normalize(pattern);
  const shapes = [base, ...rotations.map(angle => rotateTimes(base, angle, rotate))];
  return Array.from(new Map(shapes.map(shape => [JSON.stringify(shape), shape])).values());
};

export const getPatternPermutations = (pattern: number[][], rotations: number[], exactPattern = false): number[][][] => {
  if (pattern.length === 0) return [];
  if (exactPattern) {
    const orientations = [pattern, ...rotations.map(angle => rotateTimes(pattern, angle, rotateInPlace))];
    return Array.from(new Map(orientations.map(orientation => [JSON.stringify(orientation), orientation])).values());
  }
  const uniqueShapes = new Map(getPatternRotations(pattern, rotations).map(shape => [JSON.stringify(shape), shape]));
  const permutations = new Map<string, number[][]>();
  uniqueShapes.forEach(shape => {
    const maxRow = Math.max(...shape.map(([row]) => row));
    const maxCol = Math.max(...shape.map(([, col]) => col));
    for (let rowOffset = 0; rowOffset <= 4 - maxRow; rowOffset++) {
      for (let colOffset = 0; colOffset <= 4 - maxCol; colOffset++) {
        const placement = shape.map(([row, col]) => [row + rowOffset, col + colOffset]);
        permutations.set(JSON.stringify(placement), placement);
      }
    }
  });
  return Array.from(permutations.values());
};

export const asGameDefinition = (game: CustomGame) => ({
  name: game.name,
  tags: ['Custom'],
  variants: [{
    rules: game.description || 'Match the highlighted pattern',
    length: game.length || 'Custom',
    dynamicFreeSpace: game.allowFreeSpace,
    freeSpace: game.allowFreeSpace,
    boards: [() => game.patterns?.length ? game.patterns : getPatternPermutations(game.pattern, getGameRotations(game), game.exactPattern)]
  }]
});
