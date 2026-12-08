/** Where an admin lands after stopping: the member's page in Settings > Users. */
export const memberPageHref = (userId: string): string => `/settings/users/${encodeURIComponent(userId)}`;
