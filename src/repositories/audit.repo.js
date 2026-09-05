"use strict";

/**
 * Registro de auditoria (hallazgo M2).
 *
 * Toda accion que afecte notas, identidades o permisos pasa por aqui. Es lo que
 * permite responder "quien cambio esta nota y cuando" ante una reclamacion.
 */
function createAuditRepo(db) {
  const insert = db.prepare(`
    INSERT INTO audit_log (actor_id, actor_role, action, entity_type, entity_id,
                           old_value, new_value, ip_hash)
    VALUES (@actor_id, @actor_role, @action, @entity_type, @entity_id,
            @old_value, @new_value, @ip_hash)
  `);

  const listByEntity = db.prepare(`
    SELECT * FROM audit_log
    WHERE entity_type = ? AND entity_id = ?
    ORDER BY occurred_at DESC, id DESC
    LIMIT ?
  `);

  const serialize = (value) =>
    value === undefined || value === null ? null : JSON.stringify(value);

  return {
    record({
      actorId = null,
      actorRole = null,
      action,
      entityType,
      entityId = null,
      oldValue = null,
      newValue = null,
      ipHash = null
    }) {
      insert.run({
        actor_id: actorId,
        actor_role: actorRole,
        action,
        entity_type: entityType,
        entity_id: entityId,
        old_value: serialize(oldValue),
        new_value: serialize(newValue),
        ip_hash: ipHash
      });
    },

    /** Atajo que toma actor e IP de la peticion. */
    recordFromRequest(req, { action, entityType, entityId = null, oldValue = null, newValue = null }) {
      this.record({
        actorId: (req.session && req.session.userId) || null,
        actorRole: (req.session && req.session.role) || null,
        action,
        entityType,
        entityId,
        oldValue,
        newValue,
        ipHash: req.ipHash || null
      });
    },

    historyFor(entityType, entityId, limit = 100) {
      return listByEntity.all(entityType, entityId, limit);
    }
  };
}

module.exports = { createAuditRepo };
