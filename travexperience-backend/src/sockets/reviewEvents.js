const getReviewRoom = (entityType, entityId) =>
  `review:${entityType}:${String(entityId).toLowerCase()}`;

const publishReviewEvent = (io, eventName, payload) => {
  if (!io) return;

  io.to(getReviewRoom(payload.entityType, payload.entityId)).emit(eventName, payload);
};

module.exports = { getReviewRoom, publishReviewEvent };
