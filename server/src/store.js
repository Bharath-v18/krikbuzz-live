const toBall = (row) => ({ ...row.data, commentary: row.commentary });

export function createStore(db) {
  return {
    insertBall: (matchId, b) => db.query(
      'INSERT INTO balls (match_id, seq, game, innings, over_no, data) VALUES ($1,$2,$3,$4,$5,$6)',
      [matchId, b.seq, b.game, b.innings, b.over, JSON.stringify(b)]),
    async ballsSince(matchId, since) {
      return (await db.query('SELECT data, commentary FROM balls WHERE match_id=$1 AND seq>$2 ORDER BY seq', [matchId, since])).map(toBall);
    },
    async gameBalls(matchId, game) {
      return (await db.query('SELECT data, commentary FROM balls WHERE match_id=$1 AND game=$2 ORDER BY seq', [matchId, game])).map(toBall);
    },
    async recentBalls(matchId, limit) {
      return (await db.query('SELECT data, commentary FROM balls WHERE match_id=$1 ORDER BY seq DESC LIMIT $2', [matchId, limit])).map(toBall).reverse();
    },
    async lastBall(matchId) { return (await this.recentBalls(matchId, 1))[0] || null; },
    setCommentary: (matchId, seq, text) => db.query('UPDATE balls SET commentary=$3 WHERE match_id=$1 AND seq=$2', [matchId, seq, text]),
    prune: (matchId, beforeGame) => db.query('DELETE FROM balls WHERE match_id=$1 AND game<$2', [matchId, beforeGame]),

    async addPrediction(matchId, t, userId, bucket) {
      const rows = await db.query(
        `INSERT INTO predictions (match_id, game, innings, over_no, user_id, bucket) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT DO NOTHING RETURNING bucket`, [matchId, t.game, t.innings, t.over, userId, bucket]);
      return rows.length === 1;
    },
    // One statement however many fans predicted. `points` maps each bucket to its score.
    scoreOver: (matchId, t, points) => db.query(
      `UPDATE predictions SET points = CASE bucket WHEN '0-5' THEN $5::int WHEN '6-10' THEN $6::int ELSE $7::int END
       WHERE match_id=$1 AND game=$2 AND innings=$3 AND over_no=$4 AND points IS NULL`,
      [matchId, t.game, t.innings, t.over, points['0-5'], points['6-10'], points['11+']]),
    // Innings ended early: overs that will never be bowled score nothing.
    voidInnings: (matchId, game, innings) => db.query(
      'UPDATE predictions SET points=0 WHERE match_id=$1 AND game=$2 AND innings=$3 AND points IS NULL', [matchId, game, innings]),
    myPredictions: (matchId, userId) => db.query(
      `SELECT game, innings, over_no AS over, bucket, points FROM predictions
       WHERE match_id=$1 AND user_id=$2 ORDER BY created_at DESC LIMIT 10`, [matchId, userId]),
    async leaderboard(matchId) {
      const rows = await db.query(
        `SELECT u.id AS "userId", u.name, COALESCE(SUM(p.points),0)::int AS points,
                COUNT(*)::int AS predictions, COUNT(*) FILTER (WHERE p.points=10)::int AS correct
         FROM predictions p JOIN users u ON u.id=p.user_id WHERE p.match_id=$1
         GROUP BY u.id, u.name ORDER BY points DESC, correct DESC, u.id LIMIT 100`, [matchId]);
      return rows.map((r, i) => ({ rank: i + 1, ...r }));
    },

    async addChat(matchId, user, text) {
      const [row] = await db.query(
        `INSERT INTO chat (match_id, user_id, name, text) VALUES ($1,$2,$3,$4)
         RETURNING id, user_id AS "userId", name, text, created_at AS "createdAt"`, [matchId, user.id, user.name, text]);
      return row;
    },
    async recentChat(matchId) {
      return (await db.query(
        `SELECT id, user_id AS "userId", name, text, created_at AS "createdAt" FROM chat WHERE match_id=$1 ORDER BY id DESC LIMIT 50`,
        [matchId])).reverse();
    },

    saveSummary: (matchId, game, innings, data) => db.query(
      'INSERT INTO summaries (match_id, game, innings, data) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [matchId, game, innings, JSON.stringify(data)]),
    async summaries(matchId) {
      return (await db.query('SELECT game, innings, data FROM summaries WHERE match_id=$1 ORDER BY game DESC, innings DESC LIMIT 4', [matchId]))
        .map((r) => ({ game: r.game, innings: r.innings, ...r.data }));
    },
  };
}
