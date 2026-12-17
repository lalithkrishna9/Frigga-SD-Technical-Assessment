export function notFound(req, res) {
  res.status(404).json({ error: 'Route not found' });
}

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err?.name === 'ZodError') {
    return res.status(400).json({ error: 'Invalid input', details: err.issues.map(({ path, message }) => ({ path: path.join('.'), message })) });
  }
  // Errors raised by body-parser and friends carry their own client-error status.
  const status = err?.status || err?.statusCode;
  if (Number.isInteger(status) && status >= 400 && status < 500) {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large' });
    return res.status(status).json({ error: 'Bad request' });
  }
  if (err?.code === 11000) return res.status(409).json({ error: 'That value is already in use' });
  if (err?.name === 'ValidationError' || err?.name === 'CastError') return res.status(400).json({ error: 'Invalid input' });
  console.error(err);
  return res.status(500).json({ error: 'Something went wrong' });
}
