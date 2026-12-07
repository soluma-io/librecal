/** Where an admin lands after stopping: the member's page in Administration > Users. */
export const memberPageHref = (userId: string): string => `/admin/users/${encodeURIComponent(userId)}`;
