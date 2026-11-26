// Se carga antes que nada (node --import): fuerza el entorno de pruebas y la base de datos de pruebas.
process.env.NODE_ENV = 'test';
process.env.APP_URL ??= 'http://localhost:5173';
process.env.TEST_DATABASE_URL ??= 'postgres://uce:uce_dev_password@127.0.0.1:5433/uce_test';
