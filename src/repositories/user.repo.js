"use strict";

const PUBLIC_COLUMNS = `
  id, email, full_name, document_id, role, status, is_legacy,
  last_login_at, created_at
`;

function createUserRepo(db) {
  const stmts = {
    byId: db.prepare("SELECT * FROM users WHERE id = ?"),
    publicById: db.prepare(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = ?`),
    byEmail: db.prepare("SELECT * FROM users WHERE email = ? COLLATE NOCASE"),
    firstByRole: db.prepare(
      "SELECT * FROM users WHERE role = ? AND status = 'active' ORDER BY id LIMIT 1"
    ),
    countByRole: db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = ?"),

    insert: db.prepare(`
      INSERT INTO users (email, password_hash, password_algo, full_name, document_id, role, status, is_legacy)
      VALUES (@email, @password_hash, @password_algo, @full_name, @document_id, @role, @status, @is_legacy)
    `),

    updatePassword: db.prepare(`
      UPDATE users SET password_hash = ?, password_algo = ?, updated_at = datetime('now')
      WHERE id = ?
    `),

    updateProfile: db.prepare(`
      UPDATE users SET full_name = @full_name, document_id = @document_id,
                       updated_at = datetime('now')
      WHERE id = @id
    `),

    updateStatus: db.prepare(`
      UPDATE users SET status = ?, updated_at = datetime('now') WHERE id = ?
    `),

    registerFailure: db.prepare(`
      UPDATE users
      SET failed_logins = failed_logins + 1,
          locked_until = CASE
            WHEN failed_logins + 1 >= @lock_after
            THEN datetime('now', '+' || @lock_minutes || ' minutes')
            ELSE locked_until
          END,
          updated_at = datetime('now')
      WHERE id = @id
    `),

    registerSuccess: db.prepare(`
      UPDATE users
      SET failed_logins = 0, locked_until = NULL,
          last_login_at = datetime('now'), updated_at = datetime('now')
      WHERE id = ?
    `),

    /** Estudiantes de un grupo, con su estado de matricula. */
    listByGroup: db.prepare(`
      SELECT u.id, u.email, u.full_name, u.document_id, u.status, u.is_legacy,
             u.last_login_at, e.id AS enrollment_id, e.status AS enrollment_status,
             e.enrolled_at
      FROM enrollments e
      JOIN users u ON u.id = e.student_id
      WHERE e.course_group_id = ?
      ORDER BY u.full_name COLLATE NOCASE
    `),

    /** Estudiantes de todos los grupos de una materia, sin duplicados. */
    listByCourse: db.prepare(`
      SELECT DISTINCT u.id, u.email, u.full_name, u.document_id, u.status
      FROM enrollments e
      JOIN users u ON u.id = e.student_id
      JOIN course_groups g ON g.id = e.course_group_id
      WHERE g.course_id = ? AND e.status = 'active'
      ORDER BY u.full_name COLLATE NOCASE
    `),

    searchStudents: db.prepare(`
      SELECT ${PUBLIC_COLUMNS} FROM users
      WHERE role = 'student' AND (full_name LIKE @q COLLATE NOCASE OR email LIKE @q COLLATE NOCASE)
      ORDER BY full_name COLLATE NOCASE
      LIMIT @limit
    `)
  };

  return {
    findById: (id) => stmts.byId.get(id) || null,
    findPublicById: (id) => stmts.publicById.get(id) || null,
    findByEmail: (email) => stmts.byEmail.get(email) || null,
    findFirstByRole: (role) => stmts.firstByRole.get(role) || null,
    countByRole: (role) => stmts.countByRole.get(role).n,

    create({
      email,
      passwordHash,
      passwordAlgo = "argon2id",
      fullName,
      documentId = null,
      role,
      status = "active",
      isLegacy = false
    }) {
      const info = stmts.insert.run({
        email,
        password_hash: passwordHash,
        password_algo: passwordAlgo,
        full_name: fullName,
        document_id: documentId,
        role,
        status,
        is_legacy: isLegacy ? 1 : 0
      });
      return stmts.byId.get(info.lastInsertRowid);
    },

    updatePassword(id, hash, algo = "argon2id") {
      stmts.updatePassword.run(hash, algo, id);
    },

    updateProfile(id, { fullName, documentId = null }) {
      stmts.updateProfile.run({ id, full_name: fullName, document_id: documentId });
      return stmts.publicById.get(id);
    },

    updateStatus(id, status) {
      stmts.updateStatus.run(status, id);
      return stmts.publicById.get(id);
    },

    /** Devuelve true si la cuenta quedo bloqueada tras este fallo. */
    registerFailedLogin(id, { lockAfter, lockMinutes }) {
      stmts.registerFailure.run({ id, lock_after: lockAfter, lock_minutes: lockMinutes });
      const user = stmts.byId.get(id);
      return Boolean(user && user.locked_until);
    },

    registerSuccessfulLogin(id) {
      stmts.registerSuccess.run(id);
    },

    isLocked(user) {
      if (!user || !user.locked_until) return false;
      // locked_until se guarda en UTC con el formato de SQLite.
      return new Date(`${user.locked_until.replace(" ", "T")}Z`) > new Date();
    },

    listByGroup: (groupId) => stmts.listByGroup.all(groupId),
    listByCourse: (courseId) => stmts.listByCourse.all(courseId),
    searchStudents: (query, limit = 25) => stmts.searchStudents.all({ q: `%${query}%`, limit })
  };
}

module.exports = { createUserRepo };
