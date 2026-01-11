const PALETTE = [
  '#0ea5e9',
  '#14b8a6',
  '#f97316',
  '#6366f1',
  '#f43f5e',
  '#22c55e',
  '#eab308',
  '#8b5cf6',
  '#0f766e',
  '#facc15',
];

const hashString = (value: string) => {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
};

export const getUserColor = (userId: string) => {
  if (!userId) {
    return '#94a3b8';
  }
  const index = hashString(userId) % PALETTE.length;
  return PALETTE[index];
};
