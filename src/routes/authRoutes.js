function registerAuthRoutes(app, tenantStore, { buildToken }) {
  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Bad Request', message: 'Email and password are required.' });
    }

    const user = tenantStore.users.find((item) => item.email.toLowerCase() === String(email).toLowerCase());
    if (!user || user.password !== password) {
      return res.status(401).json({ error: 'Unauthorized', message: 'Invalid credentials.' });
    }

    res.json({
      token: buildToken(user),
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        tenantId: user.tenantId
      }
    });
  });
}

module.exports = { registerAuthRoutes };
