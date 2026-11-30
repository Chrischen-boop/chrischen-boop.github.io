export const CATEGORIES = [
  { id: 'convenience', label: '超商', icon: '🏪' },
  { id: 'breakfast', label: '早餐店', icon: '🍳' },
  { id: 'buffet', label: '自助餐', icon: '🥢' },
  { id: 'bento', label: '便當店', icon: '🍱' },
  { id: 'noodle', label: '麵店', icon: '🍜' },
  { id: 'snack', label: '小吃', icon: '🥟' },
  { id: 'fastfood', label: '速食店', icon: '🍔' },
  { id: 'japanese', label: '日式', icon: '🍣' },
  { id: 'hotpot', label: '火鍋', icon: '🍲' },
  { id: 'cafe', label: '咖啡店', icon: '☕' },
  { id: 'restaurant', label: '一般餐廳', icon: '🍽️' },
  { id: 'home', label: '在家煮', icon: '🏠' },
];

export const CATEGORY_BY_ID = Object.fromEntries(CATEGORIES.map(c => [c.id, c]));

// 熱量為估計值
export const COMBOS = {
  convenience: [
    { name: '高蛋白輕食', items: ['即食雞胸肉', '茶葉蛋', '無糖豆漿'], kcal: 325, protein: 43 },
    { name: '地瓜蛋組合', items: ['烤地瓜', '茶葉蛋 ×2', '無糖茶'], kcal: 360, protein: 16 },
    { name: '沙拉飯糰', items: ['雞肉沙拉', '御飯糰（鮭魚）', '無糖茶'], kcal: 400, protein: 23 },
    { name: '關東煮低卡', items: ['蘿蔔', '玉米', '魚板 ×2', '茶葉蛋', '無糖豆漿'], kcal: 435, protein: 28 },
    { name: '優格水果', items: ['希臘優格', '香蕉'], kcal: 220, protein: 13 },
    { name: '超輕量', items: ['茶葉蛋 ×2', '無糖茶'], kcal: 150, protein: 14 },
  ],
  breakfast: [
    { name: '蛋餅配豆漿', items: ['原味蛋餅', '無糖豆漿'], kcal: 390, protein: 22 },
    { name: '燻雞三明治', items: ['燻雞蛋三明治（去美乃滋）', '無糖紅茶'], kcal: 300, protein: 18 },
    { name: '鮪魚吐司', items: ['鮪魚蛋吐司', '低脂鮮奶'], kcal: 480, protein: 24 },
    { name: '輕盈組', items: ['荷包蛋 ×2', '生菜沙拉', '美式咖啡'], kcal: 310, protein: 17 },
  ],
  buffet: [
    { name: '三菜一肉半碗飯', items: ['白飯半碗', '滷雞腿（去皮）', '燙青菜 ×2', '番茄炒蛋'], kcal: 680, protein: 39 },
    { name: '魚肉輕盈盤', items: ['五穀飯半碗', '烤魚', '青菜 ×3', '滷豆干'], kcal: 560, protein: 35 },
    { name: '豆腐蔬菜盤', items: ['糙米飯半碗', '涼拌豆腐', '青菜 ×3', '蛋花湯'], kcal: 450, protein: 20 },
  ],
  bento: [
    { name: '健康雞胸便當', items: ['雞胸便當（飯減半）'], kcal: 430, protein: 34 },
    { name: '雞腿便當減量', items: ['滷雞腿便當', '飯減半、去雞皮'], kcal: 620, protein: 33 },
    { name: '烤魚便當', items: ['鯖魚便當', '飯減半', '多青菜'], kcal: 600, protein: 25 },
  ],
  noodle: [
    { name: '湯麵加燙青菜', items: ['陽春湯麵（小）', '燙青菜', '滷蛋'], kcal: 440, protein: 19 },
    { name: '餛飩湯組合', items: ['餛飩湯', '燙青菜', '滷豆干'], kcal: 400, protein: 22 },
    { name: '清燉牛肉麵（小）', items: ['清燉牛肉麵小碗', '燙青菜'], kcal: 520, protein: 28 },
  ],
  snack: [
    { name: '水餃配湯', items: ['水餃 8 顆', '燙青菜', '蛋花湯'], kcal: 500, protein: 22 },
    { name: '雞肉飯組合', items: ['雞肉飯（小）', '燙青菜', '味噌湯'], kcal: 460, protein: 17 },
    { name: '蔬菜滷味', items: ['青菜 ×3', '豆干', '蛋', '冬粉'], kcal: 380, protein: 18 },
  ],
  fastfood: [
    { name: '烤雞沙拉餐', items: ['烤雞沙拉', '無糖茶'], kcal: 300, protein: 25 },
    { name: '雞塊不配薯', items: ['雞塊 6 塊', '生菜沙拉', '無糖茶'], kcal: 340, protein: 18 },
    { name: '單點漢堡', items: ['麥香雞', '美式咖啡'], kcal: 370, protein: 15 },
  ],
  japanese: [
    { name: '生魚片定食', items: ['生魚片', '白飯半碗', '味噌湯', '小菜'], kcal: 420, protein: 22 },
    { name: '握壽司 6 貫', items: ['握壽司 ×6', '味噌湯'], kcal: 350, protein: 21 },
    { name: '親子丼減飯', items: ['親子丼（飯減半）', '味噌湯'], kcal: 520, protein: 30 },
  ],
  hotpot: [
    { name: '雞肉清湯鍋', items: ['昆布湯底', '雞肉片', '蔬菜盤', '不加沙茶'], kcal: 420, protein: 32 },
    { name: '海鮮鍋', items: ['清湯底', '蝦、魚片', '蔬菜盤', '冬粉半份'], kcal: 450, protein: 30 },
    { name: '牛肉鍋（不加料）', items: ['清湯底', '牛肉片', '蔬菜盤', '跳過餃類丸類'], kcal: 500, protein: 28 },
  ],
  cafe: [
    { name: '拿鐵配蛋沙拉', items: ['無糖拿鐵', '蛋沙拉／輕食盒'], kcal: 380, protein: 20 },
    { name: '美式配貝果', items: ['美式咖啡', '原味貝果（少抹醬）'], kcal: 300, protein: 10 },
  ],
  restaurant: [
    { name: '通用減脂法', items: ['飯麵減半', '選清蒸／滷／烤', '多點一份青菜', '湯不喝'], kcal: 550, protein: 25 },
    { name: '蛋白質優先', items: ['一份肉或魚', '兩份青菜', '少量澱粉'], kcal: 500, protein: 30 },
  ],
  home: [
    { name: '雞胸蔬菜飯', items: ['雞胸肉 150g', '糙米飯半碗', '炒青菜'], kcal: 410, protein: 39 },
    { name: '鮭魚定食', items: ['烤鮭魚', '白飯半碗', '燙菠菜', '味噌湯'], kcal: 430, protein: 26 },
    { name: '番茄蛋豆腐', items: ['番茄炒蛋', '豆腐', '五穀飯半碗'], kcal: 430, protein: 20 },
    { name: '燕麥優格碗', items: ['燕麥片', '無糖優格', '香蕉'], kcal: 350, protein: 12 },
  ],
};
