module.exports = {
    preset: 'react-native',
    // Keep the RN preset transform list and compile the ESM-only HTML parser tree.
    transformIgnorePatterns: [
        'node_modules/(?!((jest-)?react-native|@react-native(-community)?|domutils|parse5|domhandler|domelementtype|dom-serializer|entities)/)',
    ],
    modulePathIgnorePatterns: ['<rootDir>/tmp/'],
    testPathIgnorePatterns: ['<rootDir>/tmp/'],
    watchPathIgnorePatterns: ['<rootDir>/tmp/'],
};
