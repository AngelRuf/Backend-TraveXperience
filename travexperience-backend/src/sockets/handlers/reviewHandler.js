const { getReviewRoom } = require('../reviewEvents');

const ENTITY_TYPES = new Set(['place', 'hotel']);
const MONGO_ID_PATTERN = /^[a-f\d]{24}$/i;

/**
 * @param {import('socket.io').Server} io
 * @param {import('socket.io').Socket} socket
 */
module.exports = (io, socket) => {
  socket.on('review:subscribe', (payload = {}) => {
    const { entityType, entityId } = payload || {};
    if (
      !ENTITY_TYPES.has(entityType) ||
      typeof entityId !== 'string' ||
      !MONGO_ID_PATTERN.test(entityId)
    ) {
      return socket.emit('review:error', {
        message: 'Se requieren un entityType y entityId válidos.',
      });
    }

    socket.join(getReviewRoom(entityType, entityId.toLowerCase()));
  });

  socket.on('review:unsubscribe', (payload = {}) => {
    const { entityType, entityId } = payload || {};
    if (
      ENTITY_TYPES.has(entityType) &&
      typeof entityId === 'string' &&
      MONGO_ID_PATTERN.test(entityId)
    ) {
      socket.leave(getReviewRoom(entityType, entityId.toLowerCase()));
    }
  });
};
