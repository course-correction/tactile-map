module.exports = function symbolTemplate(
  { componentName, jsx, props },
  { tpl },
) {
  let width = "";
  let height = "";
  let widthStr = "";
  let heightStr = "";

  // Extract width and height from the original <svg> if present
  jsx.openingElement.attributes.forEach((attr) => {
    if (attr.type === "JSXAttribute") {
      if (attr.name.name === "width") {
        if (attr.value.type === "StringLiteral") {
          widthStr = attr.value.value;
        } else if (attr.value.type === "JSXExpressionContainer") {
          widthStr = attr.value.expression.value.toString();
        }
      }
      if (attr.name.name === "height") {
        if (attr.value.type === "StringLiteral") {
          heightStr = attr.value.value;
        } else if (attr.value.type === "JSXExpressionContainer") {
          heightStr = attr.value.expression.value.toString();
        }
      }
    }
  });

  const absoluteLengths = {
    // relative to px
    cm: 96 / 2.54,
    mm: 96 / 25.4,
    in: 96,
    pt: 4 / 3,
    pc: 16,
    px: 1,
  };

  // convert to mm
  if (widthStr.endsWith("mm")) {
    width = parseFloat(widthStr.slice(0, -2)).toString();
  } else {
    for (const [unit, factor] of Object.entries(absoluteLengths)) {
      if (widthStr.endsWith(unit)) {
        width = (
          parseFloat(widthStr.slice(0, -unit.length)) *
          factor *
          (25.4 / 96)
        ).toString();
        break;
      }
    }
  }

  if (heightStr.endsWith("mm")) {
    height = parseFloat(heightStr.slice(0, -2)).toString();
  } else {
    for (const [unit, factor] of Object.entries(absoluteLengths)) {
      if (heightStr.endsWith(unit)) {
        height = (
          parseFloat(widthStr.slice(0, -unit.length)) *
          factor *
          (25.4 / 96)
        ).toString();
        break;
      }
    }
  }

  // Replace the outer <svg> with <symbol> and keep viewBox
  const modifiedJsx =
    jsx.openingElement.name.name === "svg"
      ? {
          ...jsx,
          openingElement: {
            ...jsx.openingElement,
            name: { type: "JSXIdentifier", name: "symbol" },
            attributes: [
              ...jsx.openingElement.attributes
                .filter((attr) => attr.type === "JSXAttribute")
                .filter((attr) => ["viewBox"].includes(attr.name.name)),
              // overflow visible
              /*{
                type: "JSXAttribute",
                name: { type: "JSXIdentifier", name: "overflow" },
                value: { type: "StringLiteral", value: "visible" },
              },*/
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

  const name = componentName.replace(/^Svg/, "");

  return tpl`
    import * as React from "react";
    import type { SVGProps } from "react";
    
    const ${name} = (${props}) => ${modifiedJsx};
    
    ${name}.width = ${width.toString()};
    ${name}.height = ${height.toString()};
    
    export default ${name};
  `;
};
