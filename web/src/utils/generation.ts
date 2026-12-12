// 세대 가드 — 늦은 응답이 최신 화면 상태를 덮어쓰지 않게 한다.
export type Generation = {
  next: () => number;
  isCurrent: (generation: number) => boolean;
};

export function createGeneration(): Generation {
  let current = 0;
  return {
    next: () => ++current,
    isCurrent: (generation) => generation === current,
  };
}
