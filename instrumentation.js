export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startMorningDispatchScheduler } = await import('./lib/orders/morningDispatch');
    startMorningDispatchScheduler();
  }
}
