/** The stored language of the account behind an address, or null when there is none (guests, unknown addresses). */
export async function recipientLocale(find: (email: string) => Promise<string | null>, email: string): Promise<string | null> {
  return (await find(email.toLowerCase())) ?? null;
}
