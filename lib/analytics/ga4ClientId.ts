export function getGa4ClientIdFromRequest(req: Request): string | null {
  const cookie = (req.headers.get('cookie') ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('_ga='));
  if (!cookie) return null;

  const value = cookie.slice('_ga='.length).replace(/^"|"$/g, '');
  const match = /^GA\d+\.\d+\.(\d{1,20}\.\d{1,20})$/.exec(value);
  return match?.[1] ?? null;
}
