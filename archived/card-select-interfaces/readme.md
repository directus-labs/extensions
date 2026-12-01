# DEPRECATED

> **This extension is deprecated and no longer maintained. It will not receive updates or Directus 12 support.**
> Use the built-in [Card Select and Card Select (Multiple)](https://directus.com/docs/guides/data-model/interfaces#card-select) interfaces instead (Directus 12.7+). They add search, plus icons or images on each card. Existing fields don't switch over on their own, so change each supported field's interface to Card Select or Card Select (Multiple) before uninstalling this extension. The built-in single-select interface does not support Decimal fields; retain this extension for those fields or choose another Decimal-compatible interface before uninstalling it. Cards that use SVG icons will need an icon or image instead.

---

# Card Select Interfaces

![Screenshot of the Card Select interfaces in a form](https://raw.githubusercontent.com/directus-labs/extensions/main/archived/card-select-interfaces/docs/card-select-interfaces.png)

A bundle of card-based interfaces for Directus that provides selection options for both radio (single select) and checkbox (multiple select) inputs.

This bundle includes:
- Radio Cards Interface
- Checkbox Cards Interface

## Installation

To install the extension, follow the [Official Guide](https://docs.directus.io/extensions/installing-extensions.html) for installing extensions from the Marketplace or manually.

## Interfaces

### Radio Cards Interface

A card-based single selection interface that replaces the standard radio button input with visually appealing cards. Perfect for when you want to provide users with rich visual choices. Supports single selection.

Field Types: String, Integer, Float, Decimal, Big Integer

![Radio Cards Interface Example](https://raw.githubusercontent.com/directus-labs/extensions/main/archived/card-select-interfaces/docs/radio-cards-example.png)

![Radio Cards Interface Config](https://raw.githubusercontent.com/directus-labs/extensions/main/archived/card-select-interfaces/docs/radio-cards-config.png)

### Checkbox Cards Interface

A card-based multiple selection interface that replaces standard checkboxes with interactive cards. Ideal for allowing users to select multiple options in a more engaging way. Supports multiple selections.

Field Types: JSON, CSV

![Checkbox Cards Interface Example](https://raw.githubusercontent.com/directus-labs/extensions/main/archived/card-select-interfaces/docs/checkbox-cards-example.png)

![Checkbox Cards Interface Config](https://raw.githubusercontent.com/directus-labs/extensions/main/archived/card-select-interfaces/docs/checkbox-cards-config.png)

## Configuration Options

- **Choices** - A list of card options with the following properties for each:
  - Text - Label to show in the studio interface
  - Value - Value to be stored in the database
  - Description - Optional description to display below the text label
  - Icon Type - Choose between:
    - Icon - Use a Directus system icon
    - SVG - Use custom SVG markup
    - Image - Use an uploaded image
  - Icon/SVG/Image - The actual icon content based on selected type
- **Grid Size** - Number of columns in the grid layout (2-6 columns)
- **Enable Search** - Toggle search functionality to filter cards by text
