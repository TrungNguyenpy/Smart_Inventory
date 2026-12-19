// Fictional F&B demo. All quantities and prices are in base units (g/ml/piece, VND).
export const suppliers = [
  ["coffee", "Demo - Xưởng rang Cao Nguyên", 3],
  ["dairy", "Demo - Sữa và thực phẩm lạnh", 1],
  ["produce", "Demo - Nông sản Vườn Xanh", 1],
  ["dry", "Demo - Nguyên liệu pha chế", 3],
  ["bakery", "Demo - Bếp bánh Sớm Mai", 1],
  ["pack", "Demo - Bao bì và vật tư", 4],
];

// code, name, category, supplier key, base unit, package code, factor,
// opening quantity, minimum, manual daily usage, typical shelf life (null = no expiry), unit cost
const rows = [
  ["CF-ARABICA","Cà phê Arabica rang","Cà phê & trà","coffee","g","túi",1000,18000,5000,1500,90,280],
  ["CF-ROBUSTA","Cà phê Robusta rang","Cà phê & trà","coffee","g","túi",1000,11000,3000,1000,90,190],
  ["TRA-DEN","Trà đen lá","Cà phê & trà","dry","g","túi",500,4500,1500,350,180,180],
  ["TRA-NHAI","Trà xanh hoa nhài","Cà phê & trà","dry","g","túi",500,5000,1200,250,180,220],
  ["MATCHA","Bột matcha","Cà phê & trà","dry","g","gói",100,300,500,120,90,1100],
  ["SUA-TUOI","Sữa tươi thanh trùng","Sữa & kem","dairy","ml","hộp",1000,18000,6000,2800,10,32],
  ["SUA-DAC","Sữa đặc","Sữa & kem","dairy","g","lon",380,7600,1900,700,180,70],
  ["KEM","Kem whipping","Sữa & kem","dairy","ml","hộp",1000,5000,2000,600,30,135],
  ["SUA-CHUA","Sữa chua nguyên chất","Sữa & kem","dairy","g","hộp",1000,24000,2000,700,21,48],
  ["SUA-YEN-MACH","Sữa yến mạch","Sữa & kem","dairy","ml","hộp",1000,0,3000,800,180,57],
  ["CHANH","Chanh tươi","Trái cây","produce","g","kg",1000,8000,2500,1100,10,28],
  ["CAM","Cam vàng","Trái cây","produce","g","kg",1000,14000,4000,1800,14,35],
  ["DAU","Dâu tây","Trái cây","produce","g","hộp",500,3000,1500,650,5,125],
  ["XOAI","Xoài chín","Trái cây","produce","g","kg",1000,5000,2000,800,7,42],
  ["DUONG","Đường cát trắng","Pha chế","dry","g","kg",1000,25000,5000,2200,365,24],
  ["SYRUP-VANI","Syrup vani","Pha chế","dry","ml","chai",750,4500,1500,400,365,160],
  ["SYRUP-CARAMEL","Syrup caramel","Pha chế","dry","ml","chai",750,2250,1500,350,365,155],
  ["CACAO","Bột cacao","Pha chế","dry","g","túi",500,4000,1500,350,180,240],
  ["CROISSANT","Bánh croissant đông lạnh","Đồ ăn nhẹ","bakery","piece","hộp",12,48,12,10,30,14000],
  ["SANDWICH","Bánh mì sandwich","Đồ ăn nhẹ","bakery","piece","túi",10,30,10,8,5,5500],
  ["LY-500","Ly giấy 500 ml","Bao bì","pack","piece","cây",50,600,200,120,null,1450],
  ["NAP-500","Nắp ly 500 ml","Bao bì","pack","piece","túi",50,600,200,120,null,550],
  ["ONG-HUT","Ống hút giấy","Bao bì","pack","piece","hộp",100,700,200,100,null,320],
  ["TUI-GIAY","Túi giấy mang đi","Bao bì","pack","piece","túi",50,150,100,null,null,1800],
];
export const catalog = rows.map(([code,name,category,supplier,baseUnit,pack,factor,quantity,minStock,manualDailyUsage,shelfLifeDays,cost]) =>
  ({code:"FNB-"+code,name,category,supplier,baseUnit,pack,factor,quantity,minStock,manualDailyUsage,shelfLifeDays,cost,trackExpiry:shelfLifeDays!==null}));
export const byCode = Object.fromEntries(catalog.map(s=>[s.code.slice(4),s]));
// Short/expired lots are legitimate receipts as of the business date yesterday.
export const expiryOverride = {"SUA-CHUA":2,"DAU":1,"SANDWICH":0};
