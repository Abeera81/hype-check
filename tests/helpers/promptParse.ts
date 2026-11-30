export function idsIn(user: string): number[] {
  return [...user.matchAll(/^\[(\d+)\] /gm)].map((match) => Number(match[1]));
}

export function ratingsFor(user: string, strengthOf: (id: number) => number) {
  return { ratings: idsIn(user).map((id) => ({ id, strength: strengthOf(id) })) };
}
