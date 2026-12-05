const variants = {
  development: {
    name: 'Adaptle Dev',
    androidPackage: 'com.provenri.adaptle.dev',
    scheme: 'adaptle-dev',
  },
  preview: {
    name: 'Adaptle Preview',
    androidPackage: 'com.provenri.adaptle.preview',
    scheme: 'adaptle-preview',
  },
  production: {
    name: 'Adaptle',
    androidPackage: 'com.provenri.adaptle',
    scheme: 'adaptle',
  },
};

module.exports = ({ config }) => {
  const variant = process.env.APP_VARIANT || 'production';
  const selected = variants[variant];
  if (!selected) {
    throw new Error(
      `Unsupported APP_VARIANT "${variant}". Expected development, preview, or production.`
    );
  }

  return {
    ...config,
    name: selected.name,
    scheme: selected.scheme,
    android: {
      ...config.android,
      package: selected.androidPackage,
    },
    extra: {
      ...config.extra,
      appVariant: variant,
    },
  };
};
