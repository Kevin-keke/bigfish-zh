/**
 * Which day a page of the diary is, counted back from today. Bigfish's days
 * are not numbered for anyone looking on.
 */
export const describeDay = (daysAgo: number): string => {
  if (daysAgo <= 0) {
    return "今天";
  }

  return daysAgo === 1 ? "昨天" : `${daysAgo} 天前`;
};
