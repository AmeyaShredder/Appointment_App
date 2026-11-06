import {
  GraphQLError,
  Kind,
  type FragmentDefinitionNode,
  type SelectionSetNode,
  type ValidationRule,
} from 'graphql';

/**
 * Rejects queries nested deeper than `maxDepth`, which would otherwise let a
 * client make the server resolve huge object graphs from one small request.
 * Introspection fields (`__schema`, `__type`) are not counted.
 */
export function depthLimit(maxDepth: number): ValidationRule {
  return (context) => {
    const fragments = new Map<string, FragmentDefinitionNode>();
    for (const definition of context.getDocument().definitions) {
      if (definition.kind === Kind.FRAGMENT_DEFINITION) {
        fragments.set(definition.name.value, definition);
      }
    }

    const measure = (selectionSet: SelectionSetNode, depth: number, seen: Set<string>): number => {
      let deepest = depth;
      for (const selection of selectionSet.selections) {
        if (selection.kind === Kind.FIELD) {
          if (selection.name.value.startsWith('__')) continue;
          if (selection.selectionSet) {
            deepest = Math.max(deepest, measure(selection.selectionSet, depth + 1, seen));
          }
        } else if (selection.kind === Kind.INLINE_FRAGMENT) {
          deepest = Math.max(deepest, measure(selection.selectionSet, depth, seen));
        } else {
          const name = selection.name.value;
          const fragment = fragments.get(name);
          if (fragment && !seen.has(name)) {
            deepest = Math.max(
              deepest,
              measure(fragment.selectionSet, depth, new Set([...seen, name])),
            );
          }
        }
      }
      return deepest;
    };

    return {
      OperationDefinition(node) {
        const depth = measure(node.selectionSet, 1, new Set());
        if (depth > maxDepth) {
          context.reportError(
            // Apollo reports this with code GRAPHQL_VALIDATION_FAILED.
            new GraphQLError(`Query is nested ${depth} levels deep; the maximum is ${maxDepth}`, {
              nodes: [node],
            }),
          );
        }
      },
    };
  };
}
