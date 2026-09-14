import { Image } from "lucide-react";

function SalesEngineProductThumb({ imageUrl, name }) {
  if (imageUrl) {
    return (
      <img
        className="sales-engine-product-thumb"
        src={imageUrl}
        alt={name ? `${name} product` : "Product"}
      />
    );
  }

  return (
    <span className="sales-engine-product-thumb sales-engine-product-thumb-empty" aria-label="No product image">
      <Image size={20} />
    </span>
  );
}

export default SalesEngineProductThumb;
