import Resolver from '@forge/resolver';

const resolver = new Resolver();

// Placeholder for panel backend calls. The panel currently needs none
// because the Rovo agent does the work; add definitions here as needed.
resolver.define('ping', () => 'ok');

export const handler = resolver.getDefinitions();
