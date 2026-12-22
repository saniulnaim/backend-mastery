# Database Schema

Prisma + SQLite. Source of truth: `prisma/schema.prisma`.

```mermaid
erDiagram
  User ||--o| Cart : "has one"
  User ||--o{ Order : places
  Category ||--o{ Product : contains
  Cart ||--o{ CartItem : holds
  Product ||--o{ CartItem : "in"
  Order ||--o{ OrderItem : contains
  Product ||--o{ OrderItem : "snapshot of"

  User {
    int id PK
    string email UK
    string passwordHash
    string name
    Role role
  }
  Category {
    int id PK
    string name UK
    string slug UK
  }
  Product {
    int id PK
    string name
    string slug UK
    int priceCents
    int stock
    int categoryId FK
  }
  Cart {
    int id PK
    int userId FK, UK
  }
  CartItem {
    int id PK
    int cartId FK
    int productId FK
    int quantity
  }
  Order {
    int id PK
    int userId FK
    OrderStatus status
    int totalCents
  }
  OrderItem {
    int id PK
    int orderId FK
    int productId FK
    string name
    int unitPriceCents
    int quantity
  }
```

## Relationship notes

| Relationship | Type | How | On delete |
|---|---|---|---|
| User ↔ Cart | 1-to-1 | `Cart.userId` is `@unique` | Cart cascades with User |
| Category → Product | 1-to-many | `Product.categoryId` | restrict (default) |
| User → Order | 1-to-many | `Order.userId` | restrict |
| Order → OrderItem | 1-to-many | `OrderItem.orderId` | cascades with Order |
| Cart ↔ Product | many-to-many | explicit join table `CartItem`, `@@unique([cartId, productId])` | cascades from Cart and Product |
| Order ↔ Product | many-to-many | explicit join table `OrderItem` | restrict on Product |

- **Money** is stored as integer cents (`priceCents`, `totalCents`) to avoid float errors.
- **OrderItem snapshots** `name` and `unitPriceCents` so past orders keep their price if the product changes later.
- Join tables are explicit (not Prisma implicit M-N) because they carry extra data (`quantity`).
