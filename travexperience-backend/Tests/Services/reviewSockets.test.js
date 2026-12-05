const registerReviewHandler = require('../../src/sockets/handlers/reviewHandler');
const { publishReviewEvent } = require('../../src/sockets/reviewEvents');

describe('review Socket.IO events', () => {
  it('subscribes only to a valid place or hotel review room', () => {
    const listeners = {};
    const socket = {
      on: jest.fn((event, callback) => {
        listeners[event] = callback;
      }),
      join: jest.fn(),
      leave: jest.fn(),
      emit: jest.fn(),
    };
    const entityId = '507f1f77bcf86cd799439011';

    registerReviewHandler({}, socket);
    listeners['review:subscribe']({ entityType: 'place', entityId });

    expect(socket.join).toHaveBeenCalledWith(`review:place:${entityId}`);

    listeners['review:subscribe']({ entityType: 'other', entityId });
    expect(socket.emit).toHaveBeenCalledWith('review:error', {
      message: 'Se requieren un entityType y entityId válidos.',
    });

    listeners['review:unsubscribe']({ entityType: 'place', entityId });
    expect(socket.leave).toHaveBeenCalledWith(`review:place:${entityId}`);
  });

  it('publishes the change only to the matching entity room', () => {
    const emit = jest.fn();
    const io = { to: jest.fn(() => ({ emit })) };
    const payload = {
      entityType: 'hotel',
      entityId: '507F1F77BCF86CD799439012',
      review: { comment: 'Excelente' },
      ratingAvg: 4.5,
      ratingCount: 2,
    };

    publishReviewEvent(io, 'review:created', payload);

    expect(io.to).toHaveBeenCalledWith('review:hotel:507f1f77bcf86cd799439012');
    expect(emit).toHaveBeenCalledWith('review:created', payload);
  });

  it('does not fail when Socket.IO is not initialized (for REST-only tests)', () => {
    expect(() => publishReviewEvent(null, 'review:created', {})).not.toThrow();
  });
});
