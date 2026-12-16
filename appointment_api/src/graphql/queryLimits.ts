import {
  GraphQLError,
  Kind,
  OperationTypeNode,
  type FragmentDefinitionNode,
  type SelectionSetNode,
  type ValidationRule,
} from 'graphql';

export interface QueryLimits {
  /** Deepest allowed nesting of fields. */
  maxDepth: number;
  /** Most fields one operation may select, counting every use of a fragment. */
  maxFields: number;
  /** Most top-level fields, so aliases can't pack many lists into one request. */
  maxRootFields: number;
}

export const DEFAULT_LIMITS: QueryLimits = { maxDepth: 8, maxFields: 200, maxRootFields: 5 };

/** Longest document the parser accepts. Stops oversized queries before validation runs. */
export const MAX_QUERY_TOKENS = 1000;

interface Cost {
  /** Levels of nesting below the selection set's own level. */
  depth: number;
  fields: number;
  rootFields: number;
}

const FREE: Cost = { depth: 0, fields: 0, rootFields: 0 };

/**
 * Rejects operations that would cost far more to run than to send.
 *
 * Mutations are limited to one top-level field: `login` and `signup` hash
 * passwords, and aliases would otherwise let one HTTP request run hundreds.
 *
 * Each fragment is measured once and the result reused. Measuring it again at
 * every use would make nested fragments exponentially slow to check, turning
 * this protection into an attack itself.
 */
export function queryLimits(limits: QueryLimits): ValidationRule {
  return (context) => {
    const fragments = new Map<string, FragmentDefinitionNode>();
    for (const definition of context.getDocument().definitions) {
      if (definition.kind === Kind.FRAGMENT_DEFINITION) {
        fragments.set(definition.name.value, definition);
      }
    }
    const measured = new Map<string, Cost>();

    const measureFragment = (name: string): Cost => {
      const known = measured.get(name);
      if (known) return known;
      const fragment = fragments.get(name);
      if (!fragment) return FREE;
      // Guards against cycles, which GraphQL's own rules report separately.
      measured.set(name, FREE);
      const cost = measure(fragment.selectionSet);
      measured.set(name, cost);
      return cost;
    };

    const measure = (selectionSet: SelectionSetNode): Cost => {
      const total: Cost = { depth: 0, fields: 0, rootFields: 0 };
      for (const selection of selectionSet.selections) {
        if (selection.kind === Kind.FIELD) {
          total.fields += 1;
          total.rootFields += 1;
          // Introspection is switched off in production; don't limit it in development.
          if (selection.selectionSet && !selection.name.value.startsWith('__')) {
            const inner = measure(selection.selectionSet);
            total.fields += inner.fields;
            total.depth = Math.max(total.depth, inner.depth + 1);
          }
        } else {
          const inner =
            selection.kind === Kind.INLINE_FRAGMENT
              ? measure(selection.selectionSet)
              : measureFragment(selection.name.value);
          total.fields += inner.fields;
          total.rootFields += inner.rootFields;
          total.depth = Math.max(total.depth, inner.depth);
        }
      }
      return total;
    };

    return {
      OperationDefinition(node) {
        const cost = measure(node.selectionSet);
        const depth = cost.depth + 1;
        const maxRootFields =
          node.operation === OperationTypeNode.MUTATION ? 1 : limits.maxRootFields;

        // Apollo reports these with code GRAPHQL_VALIDATION_FAILED.
        const reject = (message: string) =>
          context.reportError(new GraphQLError(message, { nodes: [node] }));
        if (depth > limits.maxDepth) {
          reject(`Query is nested ${depth} levels deep; the maximum is ${limits.maxDepth}`);
        }
        if (cost.fields > limits.maxFields) {
          reject(`Query selects too many fields; the maximum is ${limits.maxFields}`);
        }
        if (cost.rootFields > maxRootFields) {
          reject(
            `Too many top-level fields in one ${node.operation}; the maximum is ${maxRootFields}`,
          );
        }
      },
    };
  };
}
