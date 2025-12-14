module.exports = function symbolTemplate(
  { componentName, jsx, props },
  { tpl },
) {
  let width = "";
  let height = "";

  // Extract width and height from the original <svg> if present
  jsx.openingElement.attributes.forEach((attr) => {
    if (attr.type === "JSXAttribute") {
      if (attr.name.name === "viewBox" && attr.value.type === "StringLiteral") {
        const viewBoxValues = attr.value.value.split(" ");
        if (viewBoxValues.length === 4) {
          width = viewBoxValues[2];
          height = viewBoxValues[3];
        }
      }
    }
  });
  // Replace the outer <svg> with <symbol> and keep viewBox
  const modifiedJsx =
    jsx.openingElement.name.name === "svg"
      ? {
          ...jsx,
          openingElement: {
            ...jsx.openingElement,
            name: { type: "JSXIdentifier", name: "symbol" },
            attributes: [
              // keep existing attributes like viewBox, width, height
              ...jsx.openingElement.attributes
                .filter((attr) => attr.type === "JSXAttribute")
                .filter(
                  (attr) =>
                    !["width", "height", "xmlns"].includes(attr.name.name),
                ),
              // add {...props} at the end
              {
                type: "JSXSpreadAttribute",
                argument: { type: "Identifier", name: "props" },
              },
            ],
          },
          closingElement: {
            ...jsx.closingElement,
            name: { type: "JSXIdentifier", name: "symbol" },
          },
        }
      : jsx;

  return tpl`
    import * as React from "react";
    import type { SVGProps } from "react";
    
    const ${componentName} = (${props}) => ${modifiedJsx};
    
    ${componentName}.width = ${width};
    ${componentName}.height = ${height};
    
    export default ${componentName};
  `;
};
