import { database } from './db.js';

export function cohortScores(cohortId: string) {
  return database()
    .prepare(
      "SELECT userId AS _id, SUM(points) AS points, COUNT(*) AS completed FROM reviews WHERE cohortId = ? AND decision = 'APPROVED' GROUP BY userId",
    )
    .all(cohortId) as Array<{ _id: string; points: number; completed: number }>;
}
export function userPoints(userId: string, cohortIds: string[]) {
  if (!cohortIds.length) return 0;
  const row = database()
    .prepare(
      "SELECT COALESCE(SUM(points),0) AS total FROM reviews WHERE userId = ? AND decision = 'APPROVED' AND cohortId IN (" +
        cohortIds.map(() => '?').join(',') +
        ')',
    )
    .get(userId, ...cohortIds) as { total: number };
  return row.total;
}
