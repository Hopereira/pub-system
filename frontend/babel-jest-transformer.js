const babelJest = require('babel-jest');

module.exports = babelJest.createTransformer({
  presets: [
    require.resolve('next/babel'),
    [require.resolve('@babel/preset-typescript'), { isTSX: true, allExtensions: true }],
  ],
});
