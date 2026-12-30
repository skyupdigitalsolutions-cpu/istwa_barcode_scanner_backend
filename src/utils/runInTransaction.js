// Replica set or Atlas: everything in 'work' is saved together, or nothing is.
export const createRunInTransaction = (client) => async (work) => {
  const session = client.startSession();
  try {
    return await session.withTransaction(() => work(session), { writeConcern: { w: 'majority' } });
  } finally {
    await session.endSession();
  }
};

// Normal single MongoDB, for use on one computer: it has no transactions, so work runs one at a time.
// If the computer stops in the middle of saving a bill, one invoice number can be left unused.
export function createRunOneAtATime() {
  let last = Promise.resolve();
  return (work) => {
    const result = last.then(() => work(undefined));
    last = result.catch(() => {});
    return result;
  };
}
